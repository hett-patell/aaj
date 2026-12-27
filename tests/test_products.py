"""Document AI photo entry, Dictate clean copy, Prism second opinion.

Everything is mocked: no live Sarvam calls, no spend. The Document AI
gate (a real handwritten Gujarati/Hindi/English page) has NOT been run
yet -- these tests verify request/response handling, caps, privacy
guards and fallbacks, not handwriting accuracy.
"""

import asyncio
import json
from contextlib import asynccontextmanager, closing

import pytest

from server import app as app_mod
from server import sarvam_client
from tests.conftest import make_entry

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 200
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200


@pytest.fixture()
def live(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    monkeypatch.delenv("DEMO_KILL_SWITCH", raising=False)
    for flag in ("AAJ_DOCAI_ENABLED", "AAJ_DICTATE_ENABLED",
                 "AAJ_PRISM_ENABLED"):
        monkeypatch.delenv(flag, raising=False)


def generation(client, headers):
    return client.get("/api/entries", headers=headers).json()["generation"]


def quota_total():
    with closing(app_mod._db()) as conn:
        row = conn.execute(
            "SELECT count FROM quota_counters WHERE bucket='live:__global__'"
        ).fetchone()
    return row[0] if row else 0


def mock_docai(monkeypatch, result=None):
    calls = []

    async def fake(image_bytes, filename="page.jpg",
                   content_type="image/jpeg", language="gu-IN", **kw):
        calls.append({"bytes": len(image_bytes), "filename": filename,
                      "content_type": content_type, "language": language})
        return result or {"text": "આજે બા સાથે ચા પીધી. બહુ મજા આવી.",
                          "language": "gu-IN", "partial": False,
                          "status": "completed"}

    monkeypatch.setattr(sarvam_client, "docai_parse", fake)
    return calls


def post_photo(client, headers, data=JPEG, ctype="image/jpeg", **form):
    form.setdefault("delete_generation", generation(client, headers))
    return client.post(
        "/api/entries/photo",
        files={"photo": ("page.jpg", data, ctype)},
        data=form, headers=headers)


# ----------------------------------------------------------------------
# Document AI photo entry
# ----------------------------------------------------------------------
def test_photo_preview_then_confirm_saves_source_photo(
        client, device_a, live, monkeypatch):
    calls = mock_docai(monkeypatch)
    resp = post_photo(client, device_a, language="gu-IN")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["preview"]["transcript"].startswith("આજે બા")
    assert body["preview"]["source"] == "photo"
    assert body["preview"]["image_stored"] is False
    assert calls[0]["filename"] == "page.jpg"  # user filename not forwarded
    # Nothing saved yet; preview charged exactly 2 quota units.
    entries = client.get("/api/entries?include_sample=0",
                         headers=device_a).json()["entries"]
    assert entries == []
    assert quota_total() == 2
    # Editable preview: confirm with corrected text.
    confirm = client.post("/api/entries/photo/confirm", json={
        "transcript": "આજે બા સાથે ચા પીધી. બહુ મજા આવી, ખરેખર.",
        "preview_token": body["preview_token"],
        "delete_generation": body["delete_generation"],
        "language": "gu-IN",
    }, headers=device_a)
    assert confirm.status_code == 200, confirm.text
    entry = confirm.json()["entry"]
    assert entry["source"] == "photo"
    assert entry["transcript"].endswith("ખરેખર.")
    assert quota_total() == 2  # confirm covered by the preview's 2 units
    # Token is single-use.
    again = client.post("/api/entries/photo/confirm", json={
        "transcript": "again", "preview_token": body["preview_token"],
        "delete_generation": body["delete_generation"],
    }, headers=device_a)
    assert again.status_code == 409


def test_photo_confirm_rejects_forged_and_cross_device_token(
        client, device_a, device_b, live, monkeypatch):
    mock_docai(monkeypatch)
    body = post_photo(client, device_a).json()
    forged = client.post("/api/entries/photo/confirm", json={
        "transcript": "x", "preview_token": body["preview_token"][:-4] + "0000",
        "delete_generation": body["delete_generation"],
    }, headers=device_a)
    assert forged.status_code == 422
    other = client.post("/api/entries/photo/confirm", json={
        "transcript": "x", "preview_token": body["preview_token"],
        "delete_generation": generation(client, device_b),
    }, headers=device_b)
    assert other.status_code == 422


def test_photo_delete_all_between_preview_and_confirm(
        client, device_a, live, monkeypatch):
    mock_docai(monkeypatch)
    body = post_photo(client, device_a).json()
    client.delete("/api/entries", headers=device_a)
    confirm = client.post("/api/entries/photo/confirm", json={
        "transcript": "આજે બા સાથે ચા પીધી.",
        "preview_token": body["preview_token"],
        "delete_generation": body["delete_generation"],
    }, headers=device_a)
    assert confirm.status_code == 409
    entries = client.get("/api/entries?include_sample=0",
                         headers=device_a).json()["entries"]
    assert entries == []


def test_photo_type_size_and_generation_guards(
        client, device_a, live, monkeypatch):
    calls = mock_docai(monkeypatch)
    # Not an image at all.
    assert post_photo(client, device_a, data=b"GIF89a" + b"\x00" * 50,
                      ctype="image/gif").status_code == 422
    # PNG magic but declared JPEG.
    assert post_photo(client, device_a, data=PNG).status_code == 422
    # Oversize (>8MB) rejected at ingress / read.
    big = JPEG + b"\x00" * (8 * 1024 * 1024)
    assert post_photo(client, device_a, data=big).status_code == 413
    # Missing / stale delete generation.
    resp = client.post("/api/entries/photo",
                       files={"photo": ("p.jpg", JPEG, "image/jpeg")},
                       data={}, headers=device_a)
    assert resp.status_code == 428
    resp = post_photo(client, device_a, delete_generation=999)
    assert resp.status_code == 409
    assert calls == []  # Sarvam never called for rejected uploads
    # PNG happy path.
    resp = client.post("/api/entries/photo",
                       files={"photo": ("p.png", PNG, "image/png")},
                       data={"delete_generation": generation(client, device_a)},
                       headers=device_a)
    assert resp.status_code == 200
    assert calls[0]["filename"] == "page.png"


def test_photo_kill_switch_flag_and_no_key(
        client, device_a, live, monkeypatch):
    mock_docai(monkeypatch)
    monkeypatch.setenv("DEMO_KILL_SWITCH", "1")
    assert post_photo(client, device_a).status_code == 503
    monkeypatch.delenv("DEMO_KILL_SWITCH")
    monkeypatch.setenv("AAJ_DOCAI_ENABLED", "0")
    assert post_photo(client, device_a).status_code == 503
    monkeypatch.delenv("AAJ_DOCAI_ENABLED")
    monkeypatch.delenv("SARVAM_API_KEY")
    assert post_photo(client, device_a).status_code == 503


def test_photo_job_failure_and_timeout_mapping(
        client, device_a, live, monkeypatch):
    mock_docai(monkeypatch, {"text": "", "error": "empty"})
    assert post_photo(client, device_a).status_code == 422
    mock_docai(monkeypatch, {"text": "", "error": "timeout"})
    assert post_photo(client, device_a).status_code == 504
    mock_docai(monkeypatch, {"text": "", "error": "unavailable"})
    assert post_photo(client, device_a).status_code == 503


def test_extract_docai_text_ordering_and_furniture():
    payload = {"status": "partially_completed", "documents": [{
        "language": "gu-IN", "partial": True, "pages": [{"page_num": 1,
            "blocks": [
                {"text": "બીજી લીટી", "layout_tag": "paragraph",
                 "reading_order": 2},
                {"text": "પહેલી લીટી", "layout_tag": "paragraph",
                 "reading_order": 1},
                {"text": "42", "layout_tag": "page-number",
                 "reading_order": 3},
                {"text": "<table><tr><td>ચા</td></tr></table>",
                 "layout_tag": "table", "reading_order": 4},
            ]}]}]}
    text, language, partial = sarvam_client.extract_docai_text(payload)
    assert text.index("પહેલી") < text.index("બીજી")
    assert "42" not in text
    assert "ચા" in text and "<table>" not in text
    assert language == "gu-IN" and partial is True


class _FakeResp:
    def __init__(self, status, payload):
        self.status_code = status
        self._payload = payload

    def json(self):
        return self._payload


def _fake_http(monkeypatch, handler):
    calls = []

    class FakeClient:
        async def post(self, url, **kw):
            calls.append(("POST", url, kw))
            return handler("POST", url, kw)

        async def get(self, url, **kw):
            calls.append(("GET", url, kw))
            return handler("GET", url, kw)

    @asynccontextmanager
    async def fake_cm():
        yield FakeClient()

    monkeypatch.setattr(sarvam_client, "_http_client", fake_cm)
    return calls


def test_docai_parse_submit_poll_results(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    statuses = iter(["running", "completed"])

    def handler(method, url, kw):
        if url.endswith("/doc-ai/v1/job/parse"):
            assert kw["data"]["content_type"] == "handwritten"
            assert kw["data"]["output_format"] == "md"
            assert kw["data"]["language"] == "gu-IN"
            assert "Idempotency-Key" in kw["headers"]
            return _FakeResp(201, {"job_id": "job-123", "status": "pending"})
        if url.endswith("/status"):
            return _FakeResp(200, {"status": next(statuses)})
        if url.endswith("/results"):
            return _FakeResp(200, {"status": "completed", "documents": [{
                "language": "gu-IN", "pages": [{"page_num": 1, "blocks": [
                    {"text": "હાથે લખેલી નોંધ", "layout_tag": "paragraph",
                     "reading_order": 1}]}]}]})
        raise AssertionError(url)

    calls = _fake_http(monkeypatch, handler)
    result = asyncio.run(sarvam_client.docai_parse(
        JPEG, poll_interval=0, max_wait=5))
    assert result["text"] == "હાથે લખેલી નોંધ"
    assert [c[0] for c in calls] == ["POST", "GET", "GET", "GET"]


def test_docai_parse_poll_timeout_and_failure(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")

    def running(method, url, kw):
        if method == "POST":
            return _FakeResp(201, {"job_id": "job-1", "status": "pending"})
        return _FakeResp(200, {"status": "running"})

    _fake_http(monkeypatch, running)
    result = asyncio.run(sarvam_client.docai_parse(
        JPEG, poll_interval=0, max_wait=0))
    assert result["error"] == "timeout"

    def failed(method, url, kw):
        if method == "POST":
            return _FakeResp(201, {"job_id": "job-1", "status": "pending"})
        return _FakeResp(200, {"status": "failed"})

    _fake_http(monkeypatch, failed)
    result = asyncio.run(sarvam_client.docai_parse(
        JPEG, poll_interval=0, max_wait=5))
    assert result["error"] == "failed"


# ----------------------------------------------------------------------
# Dictate clean copy
# ----------------------------------------------------------------------
def mock_dictate(monkeypatch, result=None):
    calls = []

    async def fake(audio_bytes, filename="entry.webm",
                   content_type="application/octet-stream",
                   vocabulary_names=None):
        calls.append({"vocabulary": vocabulary_names})
        return result or {
            "text": "બા સાથે ચા પીધી, બહુ મજા આવી.",
            "transcript": "um બા સાથે ચા પીધી બહુ મજા આવી",
            "corrections": [{"heard": "બા", "wrote": "બા",
                             "source": "vocabulary"}],
            "degraded": None, "language_code": "gu-IN"}

    monkeypatch.setattr(sarvam_client, "dictate_clean", fake)
    return calls


def test_dictate_endpoint_vocab_and_verbatim_preserved(
        client, device_a, live, monkeypatch):
    make_entry(client, device_a, "Walked with Priya near the lake today.")
    calls = mock_dictate(monkeypatch)
    resp = client.post(
        "/api/dictate/text",
        files={"audio": ("entry.webm", b"\x1aE\xdf\xa3" + b"\x00" * 100,
                         "audio/webm")},
        data={"duration_ms": "8000"}, headers=device_a)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["transcript"].startswith("um ")  # verbatim kept
    assert body["text"] != body["transcript"]    # clean copy separate
    assert body["corrections"]
    assert "Priya" in (calls[0]["vocabulary"] or [])
    assert quota_total() >= 1
    # Saving stores verbatim as transcript, clean copy alongside.
    entry = make_entry(
        client, device_a, body["transcript"], source="dictate",
        clean_copy=body["text"], clean_corrections=body["corrections"])
    assert entry["transcript"] == body["transcript"]
    assert entry["clean_copy"] == body["text"]
    assert entry["source"] == "dictate"
    assert entry["clean_corrections"][0]["wrote"] == "બા"


def test_dictate_degraded_and_guards(client, device_a, live, monkeypatch):
    mock_dictate(monkeypatch, {
        "text": "raw words", "transcript": "raw words", "corrections": [],
        "degraded": "finishing unavailable", "language_code": "en-IN"})
    resp = client.post(
        "/api/dictate/text",
        files={"audio": ("e.webm", b"x" * 100, "audio/webm")},
        data={"duration_ms": "5000"}, headers=device_a)
    assert resp.status_code == 200
    assert resp.json()["degraded"] == "finishing unavailable"
    assert resp.json()["text"] == resp.json()["transcript"]
    # Clip longer than 30s rejected before any Sarvam call.
    resp = client.post(
        "/api/dictate/text",
        files={"audio": ("e.webm", b"x" * 100, "audio/webm")},
        data={"duration_ms": "45000"}, headers=device_a)
    assert resp.status_code == 422
    monkeypatch.setenv("DEMO_KILL_SWITCH", "1")
    resp = client.post(
        "/api/dictate/text",
        files={"audio": ("e.webm", b"x" * 100, "audio/webm")},
        data={}, headers=device_a)
    assert resp.status_code == 503
    monkeypatch.delenv("DEMO_KILL_SWITCH")
    monkeypatch.setenv("AAJ_DICTATE_ENABLED", "0")
    resp = client.post(
        "/api/dictate/text",
        files={"audio": ("e.webm", b"x" * 100, "audio/webm")},
        data={}, headers=device_a)
    assert resp.status_code == 503


def test_dictate_client_payload_and_degraded(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")

    async def fake_wav(audio, loudnorm=True):
        return b"RIFF" + b"\x00" * 40 + b"\x01\x00" * 16000

    monkeypatch.setattr(sarvam_client, "_to_wav16k", fake_wav)
    monkeypatch.setattr(sarvam_client, "wav_rms_db", lambda wav: -20.0)

    def handler(method, url, kw):
        assert url.endswith("/v2/dictate")
        assert json.loads(kw["data"]["style"]) == {"preset": "clean"}
        assert kw["data"]["mode"] == "codemix"
        vocab = json.loads(kw["data"]["vocabulary"])
        assert {"word": "Priya"} in vocab
        return _FakeResp(200, {
            "text": "um hello Priya", "transcript": "um hello Priya",
            "corrections": [], "degraded": "model busy",
            "language_code": "en-IN"})

    _fake_http(monkeypatch, handler)
    result = asyncio.run(sarvam_client.dictate_clean(
        b"audio", vocabulary_names=["Priya", "Priya", ""]))
    assert result["degraded"] == "model busy"
    assert result["text"] == result["transcript"]


# ----------------------------------------------------------------------
# Prism second opinion
# ----------------------------------------------------------------------
def mock_analysis(monkeypatch, prism_result):
    async def fake_chat(system, user, max_tokens=900):
        return {"title": "A day", "summary": "Work and family.",
                "mood_label": "calm",
                "people": [],
                "themes": [
                    {"name": "family", "quote": "family dinner"},
                    {"name": "work", "quote": "office deadline"}],
                "win": "", "intention": ""}

    async def fake_prism(transcript):
        return prism_result

    monkeypatch.setattr(sarvam_client, "chat_json", fake_chat)
    monkeypatch.setattr(sarvam_client, "prism_decide", fake_prism)


TRANSCRIPT = "Long office deadline day, then a warm family dinner."


def test_prism_confident_mood_overrides_and_theme_reranks(
        live, monkeypatch):
    mock_analysis(monkeypatch, {
        "mood": {"choice": "tired", "probability": 0.82,
                 "probabilities": {"tired": 0.82}},
        "theme": {"choice": "work", "probability": 0.9,
                  "probabilities": {"work": 0.9}}})
    analysis = asyncio.run(app_mod.analyse(TRANSCRIPT, live=True))
    assert analysis["mood_label"] == "tired"
    assert analysis["mood_score"] == -1
    assert analysis["mood_source"] == "sarvam-prism"
    assert analysis["themes"][0]["name"] == "work"


def test_prism_low_confidence_and_failure_fall_back(live, monkeypatch):
    mock_analysis(monkeypatch, {
        "mood": {"choice": "sad", "probability": 0.4,
                 "probabilities": {"sad": 0.4}},
        "theme": {"choice": "work", "probability": 0.4,
                  "probabilities": {"work": 0.4}}})
    analysis = asyncio.run(app_mod.analyse(TRANSCRIPT, live=True))
    assert analysis["mood_label"] == "calm"  # 105B result kept
    assert analysis["mood_source"] == "sarvam-105b"
    assert analysis["themes"][0]["name"] == "family"
    mock_analysis(monkeypatch, None)
    analysis = asyncio.run(app_mod.analyse(TRANSCRIPT, live=True))
    assert analysis["mood_label"] == "calm"


def test_prism_flag_off_skips_call(live, monkeypatch):
    monkeypatch.setenv("AAJ_PRISM_ENABLED", "0")
    called = []

    async def fake_prism(transcript):
        called.append(transcript)
        return {"mood": {"choice": "sad", "probability": 0.99,
                         "probabilities": {"sad": 0.99}}, "theme": None}

    mock_analysis(monkeypatch, None)
    monkeypatch.setattr(sarvam_client, "prism_decide", fake_prism)
    analysis = asyncio.run(app_mod.analyse(TRANSCRIPT, live=True))
    assert called == []
    assert analysis["mood_label"] == "calm"


def test_prism_client_payload_and_validation(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")

    def handler(method, url, kw):
        assert url.endswith("/v2/systemone")
        body = kw["json"]
        assert body["model"] == "sarvam-prism"
        assert set(body["questions"]) == {"mood", "theme"}
        assert body["questions"]["mood"]["type"] == "choice"
        assert "happy" in body["questions"]["mood"]["criteria"]
        return _FakeResp(200, {"model": "sarvam-prism", "answers": {
            "mood": {"type": "choice", "choice": "happy",
                     "confidence": 0.9,
                     "probabilities": {"happy": 0.93, "calm": 0.07}},
            "theme": {"type": "choice", "choice": "bogus",
                      "probabilities": {"bogus": 1.0}}},
            "usage": {"input_tokens": 100, "output_tokens": 0}})

    _fake_http(monkeypatch, handler)
    result = asyncio.run(sarvam_client.prism_decide("A great day"))
    assert result["mood"]["choice"] == "happy"
    assert result["mood"]["probability"] == 0.93
    assert result["theme"] is None  # invalid option dropped


def test_health_lists_new_products_and_features(client, device_a):
    body = client.get("/health").json()
    for product in ("sarvam-vision-v1", "dictate-v1", "sarvam-prism"):
        assert product in body["products"]
    assert body["features"] == {"document_ai": True, "dictate": True,
                                "prism": True, "embeddings": True,
                                "dubbing": False, "voice_agents": False}


def test_photo_token_with_dotted_device_id(client, live, monkeypatch):
    mock_docai(monkeypatch)
    headers = {"X-Device-Id": "device.with.dots-1234-5678-901234"}
    body = post_photo(client, headers).json()
    confirm = client.post("/api/entries/photo/confirm", json={
        "transcript": "આજે બા સાથે ચા પીધી.",
        "preview_token": body["preview_token"],
        "delete_generation": body["delete_generation"],
    }, headers=headers)
    assert confirm.status_code == 200, confirm.text
