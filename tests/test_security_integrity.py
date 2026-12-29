"""Security and data-integrity regression tests."""

from __future__ import annotations

import asyncio
import multiprocessing
import os
import shutil
import sqlite3
import subprocess
import sys
from pathlib import Path

from fastapi.testclient import TestClient
import httpx
import pytest

from server import app as app_mod
from server import heuristic, sarvam_client

ROOT = Path(__file__).resolve().parent.parent


def _quota_worker(db_path: str, barrier, idx: int, out_queue) -> None:
    """Independent OS process hitting the same SQLite DB concurrently."""
    # spawn starts a new interpreter; parent pytest fixtures do not cross the process boundary.
    from tests.conftest import install_mock_http
    install_mock_http(pytest.MonkeyPatch())  # isolated for the lifetime of this child
    os.environ["AAJ_DB_PATH"] = db_path
    os.environ["AAJ_SEED_PATH"] = str(Path(db_path).parent / "no-seed.json")
    os.environ["SARVAM_API_KEY"] = "test-key-not-real"
    os.environ["GLOBAL_DAILY_CAP"] = "5"
    os.environ["PER_IP_DAILY_CAP"] = "100"

    async def fake_chat(system, user, max_tokens=900):
        return None

    sarvam_client.chat_json = fake_chat
    with TestClient(app_mod.app) as client:
        barrier.wait(timeout=10)
        results = []
        for n in range(3):
            resp = client.post(
                "/api/entries/text",
                json={"transcript": f"Calm worker {idx} note {n}.", "delete_generation": client.get("/api/entries", headers={"X-Device-Id": f"device-worker-{idx:02d}-1111-2222-333344"}).json()["generation"]},
                headers={"X-Device-Id": f"device-worker-{idx:02d}-1111-2222-333344"},
            )
            results.append((resp.status_code, "warning" in resp.json()))
        out_queue.put(results)


@pytest.mark.parametrize("fail_idx", [0, 1, 2])
def test_partial_stt_segment_failures_rejected(client, device_a, monkeypatch, fail_idx):
    """Any failed speech segment (first, middle, last) must abort without saving partial text."""
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    wav = b"RIFF" + b"\x00" * 40 + b"\x00\x40" * 16000 * 60

    async def fake_wav(audio_bytes, loudnorm=True):
        return wav

    async def fake_split(w):
        return [b"s0" * 1000, b"s1" * 1000, b"s2" * 1000]

    call_idx = -1

    async def fake_once(key, blob, name, ctype, mode, lang, keyterms=None):
        nonlocal call_idx
        if blob == b"s0" * 1000:
            seg = 0
        elif blob == b"s1" * 1000:
            seg = 1
        else:
            seg = 2
        call_idx += 1
        if seg == fail_idx:
            return None
        return (f"segment {seg}", "en-IN")

    monkeypatch.setattr(sarvam_client, "_to_wav16k", fake_wav)
    monkeypatch.setattr(sarvam_client, "_split_wav", fake_split)
    monkeypatch.setattr(sarvam_client, "_saaras_once", fake_once)

    result = asyncio.run(sarvam_client.transcribe_saaras(b"x" * 4096))
    assert result is None

    # End-to-end audio endpoint returns 503 so IndexedDB retains audio for retry
    resp = client.post(
        "/api/entries/audio",
        files={"audio": ("entry.webm", b"x" * 4096, "audio/webm")},
        data={"delete_generation": "0"}, headers=device_a,
    )
    assert resp.status_code == 503
    entries = client.get("/api/entries?include_sample=0", headers=device_a).json()["entries"]
    assert entries == []


def test_trailing_quiet_wav_segment_skipped_without_failing(monkeypatch):
    """Silent trailing WAV segments (< -50 dBFS) skip STT without breaking multi-segment save."""
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    loud_pcm = b"\x00\x40" * (16000 * 10)
    quiet_pcm = b"\x00\x00" * (16000 * 5)
    loud_seg = b"RIFF" + b"\x00" * 40 + loud_pcm
    quiet_seg = b"RIFF" + b"\x00" * 40 + quiet_pcm
    full_wav = b"RIFF" + b"\x00" * 40 + b"\x00\x40" * (16000 * 40)

    async def fake_wav(audio_bytes, loudnorm=True):
        return full_wav

    async def fake_split(w):
        return [loud_seg, loud_seg, quiet_seg]

    calls = 0

    async def fake_once(key, blob, name, ctype, mode, lang, keyterms=None):
        nonlocal calls
        calls += 1
        assert blob == loud_seg  # quiet segment must not be sent or treated as failure
        return (f"spoken part {calls}", "en-IN")

    monkeypatch.setattr(sarvam_client, "_to_wav16k", fake_wav)
    monkeypatch.setattr(sarvam_client, "_split_wav", fake_split)
    monkeypatch.setattr(sarvam_client, "_saaras_once", fake_once)

    res = asyncio.run(sarvam_client.transcribe_saaras(b"x" * 4096))
    assert res is not None
    assert calls == 2
    assert res["transcript"] == "spoken part 1 spoken part 2"
    assert res["segments"] == 3


def test_decoded_audio_duration_cap_blocks_compressed_bomb(client, device_a, monkeypatch):
    """Sub-4MB upload decoding longer than MAX_AUDIO_SECONDS returns 413 before STT calls."""
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    overlong_wav = b"RIFF" + b"\x00" * 40 + b"\x00\x40" * (16000 * (sarvam_client.MAX_AUDIO_SECONDS + 5))

    async def fake_wav(audio_bytes, loudnorm=True):
        return overlong_wav

    async def fail_split(_w):
        raise AssertionError("must not split overlong audio")

    async def fail_stt(*_args, **_kwargs):
        raise AssertionError("must not invoke Sarvam on overlong audio")

    monkeypatch.setattr(sarvam_client, "_to_wav16k", fake_wav)
    monkeypatch.setattr(sarvam_client, "_split_wav", fail_split)
    monkeypatch.setattr(sarvam_client, "_saaras_once", fail_stt)

    for endpoint in ("/api/entries/audio", "/api/ask/audio"):
        resp = client.post(
            endpoint,
            files={"audio": ("bomb.ogg", b"x" * 4096, "audio/ogg")},
            data={"delete_generation": "0"} if endpoint == "/api/entries/audio" else None,
            headers=device_a,
        )
        assert resp.status_code == 413, (endpoint, resp.text)


def test_oversized_multipart_aborted_before_buffering(tmp_path, monkeypatch):
    """ASGI upload middleware rejects >4MB multipart uploads even without Content-Length."""
    monkeypatch.setenv("AAJ_DB_PATH", str(tmp_path / "asgi.db"))
    monkeypatch.setenv("AAJ_SEED_PATH", str(tmp_path / "no-seed.json"))

    async def run_asgi_stream_check():
        # Case 1: Declared Content-Length > limit -> rejected without reading body
        cl_sent = []

        async def fail_receive():
            raise AssertionError("body must not be read when Content-Length exceeds cap")

        async def cl_send(msg):
            cl_sent.append(msg)

        base_headers = [
            (b"x-device-id", b"device-aaaa-1111-2222-3333-44445555"),
            (b"content-type", b"multipart/form-data; boundary=xyz"),
        ]
        await app_mod.app({
            "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1",
            "method": "POST", "path": "/api/entries/audio",
            "raw_path": b"/api/entries/audio", "query_string": b"",
            "headers": base_headers + [(b"content-length", str(10 * 1024 * 1024).encode())],
        }, fail_receive, cl_send)
        assert cl_sent[0]["status"] == 413

        # Case 2: Streaming chunked body with NO Content-Length -> aborted before buffering 8MB
        sent_messages = []
        body_sent = 0
        first_chunk = (
            b'--xyz\r\nContent-Disposition: form-data; name="audio"; filename="big.webm"\r\n'
            b"Content-Type: audio/webm\r\n\r\n" + b"a" * (512 * 1024)
        )
        chunk = b"a" * (512 * 1024)

        async def receive():
            nonlocal body_sent
            part = first_chunk if body_sent == 0 else chunk
            body_sent += len(part)
            if body_sent > 8 * 1024 * 1024:
                raise AssertionError("middleware kept reading past 8MB")
            return {"type": "http.request", "body": part, "more_body": True}

        async def send(msg):
            sent_messages.append(msg)

        await app_mod.app({
            "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1",
            "method": "POST", "path": "/api/entries/audio",
            "raw_path": b"/api/entries/audio", "query_string": b"",
            "headers": base_headers,
        }, receive, send)
        assert sent_messages[0]["status"] == 413
        assert body_sent <= app_mod.MAX_AUDIO_MULTIPART_BYTES + len(first_chunk)

    asyncio.run(run_asgi_stream_check())


def test_read_audio_upload_enforces_chunked_limit():
    """_read_audio_upload aborts as soon as streamed UploadFile exceeds MAX_AUDIO_BYTES."""
    class FakeUpload:
        filename = "big.webm"

        def __init__(self):
            self.calls = 0

        async def read(self, size=-1):
            assert size > 0
            self.calls += 1
            if self.calls > 70:
                raise AssertionError("read too many chunks")
            return b"x" * 65536

    with pytest.raises(app_mod.HTTPException) as exc:
        asyncio.run(app_mod._read_audio_upload(FakeUpload(), limit=app_mod.MAX_AUDIO_BYTES))
    assert exc.value.status_code == 413


def test_ffmpeg_timeout_terminates_child_process(tmp_path, monkeypatch):
    """Timed-out subprocess must be terminated/killed immediately so no orphan remains."""
    pid_file = tmp_path / "child.pid"
    sleeper = tmp_path / "hang.py"
    sleeper.write_text(
        "import os, pathlib, sys, time\n"
        "pathlib.Path(sys.argv[1]).write_text(str(os.getpid()))\n"
        "time.sleep(30)\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(shutil, "which", lambda _exe: sys.executable)

    rc, _out, _err = asyncio.run(
        sarvam_client._ffmpeg([str(sleeper), str(pid_file)], timeout=0.25)
    )
    assert rc == 1
    pid = int(pid_file.read_text().strip())
    with pytest.raises(ProcessLookupError):
        os.kill(pid, 0)


def test_quota_atomic_across_multiple_processes(tmp_path):
    """Multiple independent OS processes sharing SQLite cannot exceed GLOBAL_DAILY_CAP."""
    db_file = tmp_path / "multi-worker.db"
    app_mod.storage.provision_new(db_file, app_mod._ensure_schema, app_mod._restrict_sqlite_permissions)
    ctx = multiprocessing.get_context("spawn")
    workers = 4
    barrier = ctx.Barrier(workers)
    out_q = ctx.Queue()
    procs = [
        ctx.Process(target=_quota_worker, args=(str(db_file), barrier, i, out_q))
        for i in range(workers)
    ]
    for p in procs:
        p.start()
    all_results = []
    for _ in range(workers):
        all_results.extend(out_q.get(timeout=15))
    for p in procs:
        p.join(timeout=15)
        assert p.exitcode == 0

    assert len(all_results) == 12
    assert all(status == 200 for status, _ in all_results)
    within_cap = sum(1 for _status, warned in all_results if not warned)
    degraded = sum(1 for _status, warned in all_results if warned)
    assert within_cap == 5
    assert degraded == 7

    conn = sqlite3.connect(db_file)
    total = conn.execute(
        "SELECT count FROM quota_counters WHERE bucket='live:__global__'"
    ).fetchone()[0]
    conn.close()
    assert total == 5


def test_delete_all_generation_rejects_inflight_text_and_audio_inserts(
        client, device_a, monkeypatch):
    """In-flight creates started before Delete All must fail with 409, not resurrect."""
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    monkeypatch.setenv("PER_IP_DAILY_CAP", "100")

    async def run_race():
        transport = httpx.ASGITransport(app=app_mod.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
            # 1. Text create paused in Sarvam chat while Delete All commits
            started = asyncio.Event()
            release = asyncio.Event()

            async def slow_chat(system, user, max_tokens=900):
                started.set()
                await release.wait()
                return None

            monkeypatch.setattr(sarvam_client, "chat_json", slow_chat)
            create_task = asyncio.create_task(ac.post(
                "/api/entries/text",
                json={"transcript": "In-flight thought during delete.", "delete_generation": 0},
                headers=device_a,
            ))
            await started.wait()
            del_resp = await ac.delete("/api/entries", headers=device_a)
            assert del_resp.status_code == 200 and del_resp.json()["generation"] == 1
            release.set()
            r1 = await create_task
            assert r1.status_code == 409

            listed = await ac.get("/api/entries?include_sample=0", headers=device_a)
            assert listed.json()["entries"] == []

            # 2. Audio create paused in Sarvam STT while Delete All commits
            started.clear()
            release.clear()

            async def slow_stt(*args, **kwargs):
                started.set()
                await release.wait()
                return {"transcript": "Audio spoken right before delete.",
                        "language": "en-IN", "segments": 1}

            async def fast_chat(*args, **kwargs):
                return None

            monkeypatch.setattr(sarvam_client, "transcribe_saaras", slow_stt)
            monkeypatch.setattr(sarvam_client, "chat_json", fast_chat)
            audio_task = asyncio.create_task(ac.post(
                "/api/entries/audio",
                files={"audio": ("entry.webm", b"x" * 2048, "audio/webm")},
                data={"delete_generation": "1"}, headers=device_a,
            ))
            await started.wait()
            del_resp2 = await ac.delete("/api/entries", headers=device_a)
            assert del_resp2.status_code == 200 and del_resp2.json()["generation"] == 2
            release.set()
            r2 = await audio_task
            assert r2.status_code == 409

            listed2 = await ac.get("/api/entries?include_sample=0", headers=device_a)
            assert listed2.json()["entries"] == []

            # 3. Fresh entry after Delete All succeeds cleanly
            r3 = await ac.post(
                "/api/entries/text",
                json={"transcript": "Fresh entry after wipe.", "delete_generation": 2},
                headers=device_a,
            )
            assert r3.status_code == 200

    asyncio.run(run_race())


def test_delete_all_generation_captured_before_body_streaming(
        client, device_a, monkeypatch):
    """Delete All during an in-progress body upload must reject the upload with 409."""
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    monkeypatch.setenv("PER_IP_DAILY_CAP", "100")

    async def fast_stt(*args, **kwargs):
        return {"transcript": "Uploaded while delete happened.",
                "language": "en-IN", "segments": 1}

    async def fast_chat(*args, **kwargs):
        return None

    monkeypatch.setattr(sarvam_client, "transcribe_saaras", fast_stt)
    monkeypatch.setattr(sarvam_client, "chat_json", fast_chat)

    async def run_streaming_race():
        transport = httpx.ASGITransport(app=app_mod.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
            # Case 1: Slow-uploading multipart audio request paused mid-body
            body_started = asyncio.Event()
            release_body = asyncio.Event()
            sent_messages = []
            part1 = (
                b'--race\r\nContent-Disposition: form-data; name="delete_generation"\r\n\r\n0\r\n'
                b'--race\r\nContent-Disposition: form-data; name="audio"; filename="entry.webm"\r\n'
                b"Content-Type: audio/webm\r\n\r\n" + b"x" * 1024
            )
            part2 = b"y" * 1024 + b"\r\n--race--\r\n"
            idx = 0

            async def slow_audio_receive():
                nonlocal idx
                if idx == 0:
                    idx = 1
                    body_started.set()
                    await release_body.wait()
                    return {"type": "http.request", "body": part1, "more_body": True}
                return {"type": "http.request", "body": part2, "more_body": False}

            async def send(msg):
                sent_messages.append(msg)

            scope_audio = {
                "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1",
                "method": "POST", "path": "/api/entries/audio",
                "raw_path": b"/api/entries/audio", "query_string": b"",
                "headers": [
                    (b"x-device-id", device_a["X-Device-Id"].encode()),
                    (b"content-type", b"multipart/form-data; boundary=race"),
                ],
            }
            upload_task = asyncio.create_task(app_mod.app(scope_audio, slow_audio_receive, send))
            await body_started.wait()

            # Delete All completes BEFORE upload body finishes arriving
            del1 = await ac.delete("/api/entries", headers=device_a)
            assert del1.status_code == 200 and del1.json()["generation"] == 1
            release_body.set()
            await upload_task
            assert sent_messages[0]["status"] == 409

            # Case 2: Slow-uploading typed JSON request paused mid-body
            body_started.clear()
            release_body.clear()
            text_msgs = []
            text_step = 0

            async def slow_text_receive():
                nonlocal text_step
                if text_step == 0:
                    text_step = 1
                    body_started.set()
                    await release_body.wait()
                    return {"type": "http.request", "body": b'{"transcript":"Typed mid-delete","delete_generation":1', "more_body": True}
                return {"type": "http.request", "body": b'}', "more_body": False}

            async def send_text(msg):
                text_msgs.append(msg)

            scope_text = {
                "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1",
                "method": "POST", "path": "/api/entries/text",
                "raw_path": b"/api/entries/text", "query_string": b"",
                "headers": [
                    (b"x-device-id", device_a["X-Device-Id"].encode()),
                    (b"content-type", b"application/json"),
                ],
            }
            text_task = asyncio.create_task(app_mod.app(scope_text, slow_text_receive, send_text))
            await body_started.wait()

            del2 = await ac.delete("/api/entries", headers=device_a)
            assert del2.status_code == 200 and del2.json()["generation"] == 2
            release_body.set()
            await text_task
            assert text_msgs[0]["status"] == 409

            listed = await ac.get("/api/entries?include_sample=0", headers=device_a)
            assert listed.json()["entries"] == []

    asyncio.run(run_streaming_race())


def test_ffmpeg_blocks_playlists_and_enforces_protocol_format_whitelists(
        tmp_path, monkeypatch):
    """Playlists/SSRF payloads must be rejected pre-FFmpeg and whitelists/env enforced."""
    monkeypatch.setenv("SARVAM_API_KEY", "super-secret-live-key")

    async def fail_ffmpeg(*args, **kwargs):
        raise AssertionError("ffmpeg must not run on playlist payloads")

    async def fail_stt(*args, **kwargs):
        raise AssertionError("Sarvam must not be called on playlist payloads")

    original_ffmpeg = sarvam_client._ffmpeg
    monkeypatch.setattr(sarvam_client, "_ffmpeg", fail_ffmpeg)
    monkeypatch.setattr(sarvam_client, "_saaras_once", fail_stt)

    malicious_payloads = [
        b"#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:0\nhttp://127.0.0.1:8080/internal\n",
        b"#EXT-X-KEY:METHOD=AES-128,URI=\"http://169.254.169.254/latest/meta-data/\"\n",
        b"<MPD xmlns=\"urn:mpeg:dash:schema:mpd:2011\"><BaseURL>http://10.0.0.1/x</BaseURL></MPD>",
        b"ffconcat version 1.0\nfile file:///etc/passwd\n",
        b"[playlist]\nFile1=http://localhost:8000/secret\n",
    ]
    for payload in malicious_payloads:
        assert asyncio.run(sarvam_client.transcribe_saaras(payload)) is None

    # Verify whitelist placement before -i AND stripped subprocess env/cwd
    seen_args = []
    seen_subprocess_kwargs = {}

    async def record_ffmpeg(args, stdin=None, timeout=20.0):
        seen_args.append(list(args))
        return 0, b"RIFF" + b"\x00" * 40 + b"\x00\x40" * (16000 * 5), b""

    monkeypatch.setattr(sarvam_client, "_ffmpeg", record_ffmpeg)
    asyncio.run(sarvam_client._to_wav16k(b"\x1a\x45\xdf\xa3" + b"\x00" * 64, loudnorm=False))
    in_idx = seen_args[0].index("-i")
    pw_idx = seen_args[0].index("-protocol_whitelist")
    fw_idx = seen_args[0].index("-format_whitelist")
    assert pw_idx < in_idx and seen_args[0][pw_idx + 1] == "pipe"
    assert fw_idx < in_idx and seen_args[0][fw_idx + 1] == sarvam_client.AUDIO_FORMAT_WHITELIST

    asyncio.run(sarvam_client._split_wav(b"RIFF" + b"\x00" * 40 + b"\x00\x40" * (16000 * 30)))
    split_in_idx = seen_args[1].index("-i")
    assert seen_args[1][seen_args[1].index("-protocol_whitelist") + 1] == "file"
    assert seen_args[1].index("-protocol_whitelist") < split_in_idx
    assert seen_args[1][seen_args[1].index("-format_whitelist") + 1] == "wav"
    assert seen_args[1].index("-format_whitelist") < split_in_idx

    # Real _ffmpeg invocation must strip SARVAM_API_KEY and use isolated cwd
    monkeypatch.setattr(sarvam_client, "_ffmpeg", original_ffmpeg)
    monkeypatch.setenv("SARVAM_API_KEY", "super-secret-live-key")
    monkeypatch.setattr(shutil, "which", lambda _exe: sys.executable)

    class FakeProc:
        returncode = 0

        async def communicate(self, stdin=None):
            return b"", b""

    async def fake_exec(*args, **kwargs):
        seen_subprocess_kwargs.update(kwargs)
        return FakeProc()

    monkeypatch.setattr(asyncio, "create_subprocess_exec", fake_exec)
    asyncio.run(sarvam_client._ffmpeg(["-c", "pass"]))
    assert "SARVAM_API_KEY" not in (seen_subprocess_kwargs.get("env") or {})
    assert seen_subprocess_kwargs.get("cwd") and seen_subprocess_kwargs["cwd"] != str(ROOT)


def test_audio_decode_failure_fails_closed_without_calling_sarvam(
        client, device_a, monkeypatch):
    """If both FFmpeg decode passes return None, fail closed and never call Sarvam."""
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    decode_calls = []

    async def fail_wav(audio_bytes, loudnorm=True):
        decode_calls.append(loudnorm)
        return None

    async def fail_stt(*args, **kwargs):
        raise AssertionError("raw unvalidated audio must never reach Sarvam STT")

    monkeypatch.setattr(sarvam_client, "_to_wav16k", fail_wav)
    monkeypatch.setattr(sarvam_client, "_saaras_once", fail_stt)

    assert asyncio.run(sarvam_client.transcribe_saaras(b"\x00\x01\x02" * 500)) is None
    assert decode_calls == [False, True]

    resp = client.post(
        "/api/entries/audio",
        files={"audio": ("bad.webm", b"\x00\x01\x02" * 500, "audio/webm")},
        data={"delete_generation": "0"}, headers=device_a,
    )
    assert resp.status_code == 503
    assert client.get("/api/entries?include_sample=0", headers=device_a).json()["entries"] == []

    # Segmentation failure on >25s WAV must also fail closed rather than send >30s WAV
    long_wav = b"RIFF" + b"\x00" * 40 + b"\x00\x40" * (16000 * 40)

    async def ok_wav(audio_bytes, loudnorm=True):
        return long_wav

    async def empty_split(_w):
        return []

    monkeypatch.setattr(sarvam_client, "_to_wav16k", ok_wav)
    monkeypatch.setattr(sarvam_client, "_split_wav", empty_split)
    assert asyncio.run(sarvam_client.transcribe_saaras(b"x" * 2048)) is None


def test_validate_analysis_grounds_wins_and_intentions():
    """Invented model wins/intentions must be dropped or grounded in transcript."""
    # No win/intention in transcript: invented model fields dropped to ""
    out1 = heuristic.validate_analysis({
        "title": "Tea time",
        "summary": "Calm tea with Baa.",
        "mood_label": "calm",
        "people": [{"name": "Baa", "quote": "tea with Baa"}],
        "themes": [{"name": "family", "quote": "tea with Baa"}],
        "win": "Got promoted to CEO today!",
        "intention": "Run a full marathon tomorrow morning.",
    }, "Had tea with Baa in the garden.")
    assert out1["win"] == ""
    assert out1["intention"] == ""

    # Paraphrased/invented win on transcript with a genuine heuristic win -> verbatim sentence fallback
    out2 = heuristic.validate_analysis({
        "mood_label": "happy",
        "win": "Conquered the hardest assignment ever!",
        "intention": "Learn French fluently.",
    }, "Today I finished my overdue report. Quiet evening afterward.")
    assert out2["win"] == "Today I finished my overdue report."
    assert out2["intention"] == ""

    # Verbatim win/intention preserved with original transcript casing; explicit "" honored
    out3 = heuristic.validate_analysis({
        "mood_label": "calm",
        "win": "finished my overdue report",
        "intention": "",
    }, "Today I Finished My Overdue Report. Tomorrow is Sunday.")
    assert out3["win"] == "Finished My Overdue Report"
    assert out3["intention"] == ""


def test_frontend_integrity_and_js_behavior():
    """Verify JS uuid(), deleteAll(), and syncLocalEntries() safeguards in source and runtime."""
    app_js = (ROOT / "web" / "app.js").read_text(encoding="utf-8")
    assert "Math.random" not in app_js
    assert "getRandomValues" in app_js
    assert "if (!state.backendDown) await api" not in app_js
    assert "idbClear()" in app_js
    assert "await idbClear().catch" not in app_js

    js_bin = (
        shutil.which("node")
        or shutil.which("bun")
        or (str(Path.home() / ".bun" / "bin" / "bun")
            if (Path.home() / ".bun" / "bin" / "bun").exists() else None)
    )
    assert js_bin is not None, "Need node or bun installed to execute JS harness"
    proc = subprocess.run(
        [js_bin, str(ROOT / "tests" / "js_harness.mjs"), str(ROOT / "web" / "app.js")],
        capture_output=True, text=True, timeout=15,
    )
    assert proc.returncode == 0, proc.stderr + "\n" + proc.stdout
    assert "JS_HARNESS_OK" in proc.stdout
