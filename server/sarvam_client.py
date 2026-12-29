"""Sarvam API client for Aaj -- one explicit call site per product.

Products (exact model IDs):
  - Saaras STT:   ``saaras:v4``                  POST /speech-to-text
  - Bulbul TTS:   ``bulbul:v3`` speaker ``priya`` POST /text-to-speech
  - 105B chat:    ``sarvam-105b``               POST /v2/chat/completions
  - Mayura:       ``mayura:v1``                  POST /translate
  - Document AI:  ``sarvam-vision-v1``           POST /doc-ai/v1/job/parse
  - Dictate:      ``dictate-v1``                 POST /v2/dictate
  - Prism:        ``sarvam-prism``               POST /v2/systemone
  - Token Factory embeddings: ``embeddinggemma-2`` POST /v2/embeddings
  - Content Studio dubbing: POST /dubbing/jobs (+upload/start/poll)
  - Voice Agents: instant outbound POST apps.sarvam.ai/api/outbounds/...

Verified against docs.sarvam.ai (2026-12-25): Saaras v4 ``mode=codemix``
with ``language_code=unknown`` auto-detects; the response carries
``language_code`` + ``language_probability``. REST clips are <=30s, so
longer recordings are segmented (ffmpeg, <=25s pieces) and transcribed
piece by piece, then concatenated.

Rules: key read lazily from SARVAM_API_KEY, sent only as the
``api-subscription-key`` header, never logged/returned. Every call has a
timeout and a graceful fallback; an outage degrades, never crashes.
Het chose Priya's voice; ``priya`` is a bulbul:v3 speaker (verified
gu-IN + en-IN 2026-12-25), so the model is pinned to bulbul:v3 --
never pair priya with v4. Chat verified live 2026-12-25:
sarvam-105b on /v2 needs reasoning_effort="none" or reasoning can
consume max_tokens and return empty content; conversations variant
is the fallback.
"""

from __future__ import annotations

import asyncio
from contextvars import ContextVar, Token
import ipaddress
import json
import logging
import math
import os
import re
import shutil
import tempfile
from urllib.parse import urlparse
import time
import uuid
from html import unescape as _html_unescape
from urllib.parse import quote as _url_quote
from collections import Counter, OrderedDict
from collections.abc import Callable
from contextlib import asynccontextmanager, contextmanager, suppress
from pathlib import Path

import httpx

BASE_URL = "https://api.sarvam.ai"
log = logging.getLogger("aaj.sarvam")

SAARAS_MODEL = "saaras:v4"
BULBUL_MODEL = "bulbul:v3"
CHAT_MODEL = "sarvam-105b"
CHAT_FALLBACK_MODEL = "sarvam-105b-conversations"
MAYURA_MODEL = "mayura:v1"
DOCAI_MODEL = "sarvam-vision-v1"
DICTATE_MODEL = "dictate-v1"
PRISM_MODEL = "sarvam-prism"
EMBED_MODEL = "embeddinggemma-2"
DUBBING_PRODUCT = "content-studio-dubbing"
VOICE_AGENT_PRODUCT = "voice-agents"
PRODUCTS = [SAARAS_MODEL, BULBUL_MODEL, CHAT_MODEL, MAYURA_MODEL,
            DOCAI_MODEL, DICTATE_MODEL, PRISM_MODEL, EMBED_MODEL,
            DUBBING_PRODUCT, VOICE_AGENT_PRODUCT]

BULBUL_SPEAKER = "priya"
BULBUL_V3_SPEAKERS = ("ratan", "priya", "ritu", "kavya", "ishita",
                      "neha", "pooja", "simran", "shreya", "roopa",
                      "shubh", "rahul")
# Curated picker choices -- all bulbul:v3 speakers (never pair with v4).
# Female: priya (default, Het's pick), ishita, ritu, kavya.
# Male: ratan, shubh (both documented v3 speakers).
VOICE_CHOICES = ("priya", "ishita", "ritu", "kavya", "ratan", "shubh")

SEGMENT_SECONDS = 25  # REST limit is 30s; keep headroom
MAX_AUDIO_SECONDS = 150  # hard cap above frontend 120s limit (timer jitter headroom)
MAX_DECODED_WAV_BYTES = (MAX_AUDIO_SECONDS + 3) * 16000 * 2 + 4096
TTS_CHUNK_CHARS = 900
# A different language/mode/model cannot resolve authentication, credits or rate limits.
_PROVIDER_REFUSALS = frozenset({401, 402, 403, 429})

# Strictly allow browser-recorded/uploaded audio containers; disallow playlists
# (hls, dash, concat, sdp) and network protocols to prevent SSRF via ffmpeg.
AUDIO_FORMAT_WHITELIST = "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,ogg,wav,mp3,aac,flac"
_PLAYLIST_SIG_RE = re.compile(
    rb"^\s*(?:#EXTM3U\b|#EXT-X-|<MPD\b|ffconcat\b|\[playlist\]|<ASX\b)",
    re.IGNORECASE,
)
_NET_URI_RE = re.compile(rb"(?:https?|ftp|rtsp|rtmp|tcp|udp|tls|file|concat)://", re.IGNORECASE)


def _looks_like_playlist(audio_bytes: bytes) -> bool:
    """Reject text playlist/manifest headers (M3U8/DASH/ffconcat) pre-ffmpeg."""
    head = audio_bytes[:2048]
    if _PLAYLIST_SIG_RE.search(head):
        return True
    # Also reject text manifests carrying external URIs (e.g. PLS / simple URL lists)
    if head.lstrip().startswith((b"#", b"[", b"<")) and _NET_URI_RE.search(head):
        return True
    return False

_STT_TIMEOUT = httpx.Timeout(30.0)
_TTS_TIMEOUT = httpx.Timeout(20.0)
_CHAT_TIMEOUT = httpx.Timeout(30.0)
_TEXT_TIMEOUT = httpx.Timeout(15.0)
_DOCAI_TIMEOUT = httpx.Timeout(30.0)
_DICTATE_TIMEOUT = httpx.Timeout(45.0)
_PRISM_TIMEOUT = httpx.Timeout(20.0)

_shared_client: httpx.AsyncClient | None = None
_shared_loop: asyncio.AbstractEventLoop | None = None


async def init_client() -> None:
    """Initialise a shared AsyncClient bound to the running event loop."""
    global _shared_client, _shared_loop
    loop = asyncio.get_running_loop()
    if _shared_client is not None and not _shared_client.is_closed and _shared_loop is loop:
        return
    if _shared_client is not None and not _shared_client.is_closed:
        await _shared_client.aclose()
    _shared_client = httpx.AsyncClient()
    _shared_loop = loop


async def close_client() -> None:
    """Close the shared AsyncClient on shutdown."""
    global _shared_client, _shared_loop
    if _shared_client is not None and not _shared_client.is_closed:
        await _shared_client.aclose()
    _shared_client = None
    _shared_loop = None


@asynccontextmanager
async def _http_client():
    """Yield the shared pooled client when on the same loop, else a scoped client."""
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        loop = None
    if (_shared_client is not None and not _shared_client.is_closed
            and _shared_loop is loop):
        yield _shared_client
        return
    async with httpx.AsyncClient() as client:
        yield client


_REQUEST_API_KEY: ContextVar[str | None] = ContextVar(
    "aaj_request_api_key", default=None)
_SOURCE_CHECK: ContextVar[Callable[[], bool] | None] = ContextVar(
    "aaj_source_check", default=None)
_TTS_BYPASS_CACHE: ContextVar[bool] = ContextVar(
    "aaj_tts_bypass_cache", default=False)
_LAST_NON_RETRYABLE_STATUS: ContextVar[int | None] = ContextVar(
    "aaj_last_non_retryable_status", default=None)


@contextmanager
def guard_diary_sources(still_current: Callable[[], bool]):
    """Scope the dispatch check to one operation, including retries and chunks."""
    token = _SOURCE_CHECK.set(still_current)
    try:
        yield
    finally:
        _SOURCE_CHECK.reset(token)


def set_tts_bypass_cache(flag: bool) -> Token:
    return _TTS_BYPASS_CACHE.set(bool(flag))


def reset_tts_bypass_cache(token: Token) -> None:
    _TTS_BYPASS_CACHE.reset(token)


def set_request_api_key(key: str | None) -> Token:
    cleaned = (key or "").strip()
    return _REQUEST_API_KEY.set(cleaned or None)


def reset_request_api_key(token: Token) -> None:
    _REQUEST_API_KEY.reset(token)


def server_api_key() -> str | None:
    key = os.environ.get("SARVAM_API_KEY", "").strip()
    return key or None


def server_key_configured() -> bool:
    return server_api_key() is not None


def using_request_key() -> bool:
    return _REQUEST_API_KEY.get() is not None


def get_api_key() -> str | None:
    req_key = _REQUEST_API_KEY.get()
    if req_key:
        return req_key
    return server_api_key()


def key_configured() -> bool:
    return get_api_key() is not None


async def verify_api_key(timeout: float = 10.0) -> tuple[bool, str]:
    """Check whether the active Sarvam API key is accepted by Sarvam."""
    key = get_api_key()
    if not key:
        return False, "No Sarvam AI API key configured."
    payload = {
        "input": "hello",
        "source_language_code": "en-IN",
        "target_language_code": "hi-IN",
        "model": MAYURA_MODEL,
    }
    try:
        async with _http_client() as client:
            resp = await client.post(
                f"{BASE_URL}/translate",
                headers=_headers(key),
                json=payload,
                timeout=timeout,
            )
        if resp.status_code == 200:
            return True, "Sarvam AI key verified."
        if resp.status_code in (401, 403):
            return False, "Sarvam AI rejected this API key. Check that it is active in dashboard.sarvam.ai."
        if resp.status_code == 402:
            return False, "Sarvam reports that this account is out of credits. Check Billing in the Sarvam dashboard."
        if resp.status_code == 429:
            return True, "Sarvam AI recognized this key, though it is currently rate-limited."
        return False, f"Sarvam AI returned status {resp.status_code} while checking the key."
    except Exception as exc:
        log.warning("key verify failed: %s", type(exc).__name__)
        return False, "Could not reach Sarvam AI right now to verify the key."


def _headers(key: str, json_body: bool = True) -> dict:
    headers = {"api-subscription-key": key}
    if json_body:
        headers["Content-Type"] = "application/json"
    return headers


# --------------------------------------------------------------------------
# Saaras STT -- codemix, auto-detect, segmented for >30s recordings
# --------------------------------------------------------------------------
async def _ffmpeg(args: list[str], stdin: bytes | None = None,
                  timeout: float = 20.0) -> tuple[int, bytes, bytes]:
    exe = shutil.which("ffmpeg")
    if not exe:
        return 127, b"", b"ffmpeg missing"
    proc = None
    try:
        with tempfile.TemporaryDirectory(prefix="aaj-ff-") as empty_cwd:
            safe_env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin")}
            proc = await asyncio.create_subprocess_exec(
                exe, *args,
                cwd=empty_cwd, env=safe_env,
                stdin=asyncio.subprocess.PIPE if stdin is not None else None,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
            out, err = await asyncio.wait_for(proc.communicate(stdin), timeout=timeout)
            return proc.returncode or 0, out, err
    except Exception as exc:
        log.warning("ffmpeg failed: %s", type(exc).__name__)
        return 1, b"", b""
    finally:
        if proc is not None and proc.returncode is None:
            with suppress(ProcessLookupError):
                proc.terminate()
            try:
                await asyncio.wait_for(proc.wait(), timeout=1.0)
            except BaseException:
                with suppress(ProcessLookupError):
                    proc.kill()
                with suppress(BaseException):
                    await proc.wait()


async def _to_wav16k(audio_bytes: bytes, loudnorm: bool = True) -> bytes | None:
    """Normalise any browser recording (iOS mp4/AAC, webm/opus) to 16kHz
    mono WAV, strictly restricting FFmpeg input protocols and demuxers."""
    if _looks_like_playlist(audio_bytes):
        log.warning("stt blocked playlist-like payload bytes=%s", len(audio_bytes))
        return None
    args = [
        "-v", "error",
        "-protocol_whitelist", "pipe",
        "-format_whitelist", AUDIO_FORMAT_WHITELIST,
        "-i", "pipe:0",
        "-t", str(MAX_AUDIO_SECONDS + 2),
        "-fs", str(MAX_DECODED_WAV_BYTES),
        "-ac", "1", "-ar", "16000",
    ]
    if loudnorm:
        args += ["-af", "loudnorm=I=-16:TP=-1.5:LRA=11"]
    args += ["-f", "wav", "pipe:1"]
    rc, out, _err = await _ffmpeg(args, stdin=audio_bytes, timeout=20)
    if rc != 0 or len(out) < 1000:
        log.warning("stt transcode rc=%s out=%s", rc, len(out))
        return None
    return out


def wav_duration_seconds(wav: bytes) -> float:
    """Duration of our own 16kHz mono 16-bit WAV from PCM payload length."""
    if len(wav) >= 44 and wav[:4] == b"RIFF":
        return max(0.0, len(_wav_data(wav))) / (16000 * 2)
    return max(0.0, (len(wav) - 44)) / (16000 * 2)


def sanitize_keyterms(terms) -> list[str]:
    """Saaras v4 keyterms: <=50 distinct, <=64 chars each."""
    out, seen = [], set()
    for term in terms or []:
        clean = " ".join(str(term or "").split())[:64].strip()
        if clean and clean.casefold() not in seen:
            seen.add(clean.casefold()); out.append(clean)
        if len(out) >= 50:
            break
    return out


def join_transcripts(texts: list[str]) -> str:
    """Join segment transcripts, dropping a repeated boundary phrase
    (segment joins can repeat the last words of the previous piece)."""
    joined = ""
    for text in texts:
        text = " ".join(str(text or "").split())
        if not text:
            continue
        if not joined:
            joined = text; continue
        prev, cur = joined.split(), text.split()
        drop = 0
        for n in range(min(6, len(prev), len(cur)), 1, -1):
            p_norm = [w.casefold().strip(".,!?।") for w in prev[-n:]]
            c_norm = [w.casefold().strip(".,!?।") for w in cur[:n]]
            if all(p_norm) and p_norm == c_norm:
                drop = n; break
        joined = joined + (" " + " ".join(cur[drop:]) if cur[drop:] else "")
    return joined.strip()


def plan_segments(duration_seconds: float) -> int:
    """How many <=25s REST pieces a recording needs."""
    if duration_seconds <= SEGMENT_SECONDS:
        return 1
    import math
    return math.ceil(duration_seconds / SEGMENT_SECONDS)


def _wav_data(wav: bytes) -> bytes:
    """PCM payload of a WAV, skipping fmt/LIST/etc chunks (header bytes
    counted as samples would make silence look loud)."""
    if len(wav) < 44 or wav[:4] != b"RIFF":
        return wav[44:]
    pos = 12
    while pos + 8 <= len(wav):
        chunk_id, size = wav[pos:pos + 4], int.from_bytes(
            wav[pos + 4:pos + 8], "little")
        if chunk_id == b"data":
            return wav[pos + 8:pos + 8 + size] if size else wav[pos + 8:]
        pos += 8 + size + (size % 2)
    return wav[44:]


def wav_rms_db(wav: bytes) -> float:
    """RMS level (dBFS) of 16-bit PCM WAV bytes; -inf-ish for silence."""
    import math, struct
    data = _wav_data(wav)
    if len(data) < 2:
        return -120.0
    count = len(data) // 2
    samples = struct.unpack("<%dh" % count, data[:count * 2])
    mean_sq = sum(x * x for x in samples) / count
    if mean_sq <= 0:
        return -120.0
    return 20 * math.log10((mean_sq ** 0.5) / 32768)


async def _split_wav(wav: bytes) -> list[bytes]:
    """Split normalised WAV into <=25s segments via ffmpeg segment muxer."""
    with tempfile.TemporaryDirectory(prefix="aaj-seg-") as tmp:
        src = Path(tmp) / "in.wav"
        src.write_bytes(wav)
        rc, _out, err = await _ffmpeg(
            ["-v", "error",
             "-protocol_whitelist", "file",
             "-format_whitelist", "wav",
             "-f", "wav", "-i", str(src), "-f", "segment",
             "-segment_time", str(SEGMENT_SECONDS), "-c", "copy",
             str(Path(tmp) / "seg%03d.wav")], timeout=30)
        if rc != 0:
            log.warning("stt segment rc=%s", rc)
            return []
        segments = [p.read_bytes() for p in sorted(Path(tmp).glob("seg*.wav"))
                    if p.stat().st_size > 1000]
        log.info("stt segmented into %s pieces", len(segments))
        return segments


async def _saaras_once(key, audio_bytes, filename, content_type, mode,
                       language_code, keyterms=None):
    """One STT call. Returns (transcript, detected_language|None) or None."""
    async with _http_client() as client:
        resp = await client.post(
            f"{BASE_URL}/speech-to-text",
            headers=_headers(key, json_body=False),
            files={"file": (filename, audio_bytes, content_type)},
            data={"model": SAARAS_MODEL, "language_code": language_code,
                  "mode": mode,
                  **({"keyterms": json.dumps(keyterms, ensure_ascii=False)}
                     if keyterms else {})},
            timeout=_STT_TIMEOUT,
        )
    log.info("stt mode=%s lang=%s file=%s bytes=%s status=%s",
             mode, language_code, filename, len(audio_bytes), resp.status_code)
    if resp.status_code >= 400:
        if resp.status_code in _PROVIDER_REFUSALS:
            _LAST_NON_RETRYABLE_STATUS.set(resp.status_code)
        log.warning("stt error status=%s bytes=%s", resp.status_code, len(resp.content))
        return None
    try:
        payload = resp.json()
    except Exception:
        return None
    if isinstance(payload, dict):
        detected = payload.get("language_code")
        detected = detected if isinstance(detected, str) and detected else None
        for field in ("transcript", "text", "transcription"):
            value = payload.get(field)
            if isinstance(value, str) and value.strip():
                return value.strip(), detected
    log.warning("stt empty transcript keys=%s",
                list(payload)[:8] if isinstance(payload, dict) else type(payload))
    return None


# Fallback ladder per segment; first success wins and is reused for the
# remaining segments so a working combination is not re-probed each time.
_STT_LADDER = [("codemix", "unknown"), ("transcribe", "unknown"),
               ("codemix", "gu-IN")]


async def transcribe_saaras(audio_bytes: bytes, filename: str = "entry.webm",
                            content_type: str = "application/octet-stream",
                            keyterms=None) -> dict | None:
    """Transcribe speech (any supported language, code-mixed).

    Returns {"transcript": str, "language": str|None, "segments": int}
    or None on no-key / total failure. Recordings longer than the 30s
    REST limit are split into <=25s segments; transcripts are joined and
    the language is the majority detected (weighted by transcript length,
    ties broken by first segment)."""
    key = get_api_key()
    if not key or not audio_bytes:
        return None
    safe_ctype = re.sub(r"[\r\n\t]", " ", str(content_type or ""))[:64]
    log.info("stt attempt file=%s type=%s bytes=%s",
             filename, safe_ctype, len(audio_bytes))

    if _looks_like_playlist(audio_bytes):
        log.warning("stt blocked playlist-like upload bytes=%s", len(audio_bytes))
        return None
    keyterms = sanitize_keyterms(keyterms)
    # Decoded duration and silence guards run BEFORE loudnorm/segmentation/STT;
    # fail closed if FFmpeg cannot decode so duration/silence policy is never bypassed.
    plain = await _to_wav16k(audio_bytes, loudnorm=False)
    if plain:
        dur = wav_duration_seconds(plain)
        if dur > MAX_AUDIO_SECONDS:
            log.warning("stt audio too long duration=%.1fs", dur)
            return {"transcript": "", "language": None, "segments": 0,
                    "too_long": True}
        rms = await asyncio.to_thread(wav_rms_db, plain)
        if rms < -50:
            log.info("stt silence guard rms=%.1f", rms)
            return {"transcript": "", "language": None, "segments": 0,
                    "silence": True}
    wav = await _to_wav16k(audio_bytes) or plain
    if not wav:
        log.warning("stt decode failed; failing closed without calling Sarvam")
        return None
    dur_wav = wav_duration_seconds(wav)
    if dur_wav > MAX_AUDIO_SECONDS:
        log.warning("stt audio too long duration=%.1fs", dur_wav)
        return {"transcript": "", "language": None, "segments": 0,
                "too_long": True}
    if not plain:
        rms = await asyncio.to_thread(wav_rms_db, wav)
        if rms < -50:
            log.info("stt silence guard rms=%.1f", rms)
            return {"transcript": "", "language": None, "segments": 0,
                    "silence": True}
    if dur_wav > SEGMENT_SECONDS:
        segments = await _split_wav(wav)
        if not segments:
            log.warning("stt segmentation failed for %.1fs audio; failing closed",
                        dur_wav)
            return None
        pieces = [(s, "entry.wav", "audio/wav") for s in segments]
    else:
        pieces = [(wav, "entry.wav", "audio/wav")]

    ladder = list(_STT_LADDER)

    def _piece_is_silent(blob: bytes) -> bool:
        return len(blob) >= 44 and blob[:4] == b"RIFF" and wav_rms_db(blob) < -50

    async def _transcribe_piece(blob: bytes, name: str, ctype: str,
                                cur_ladder: list[tuple[str, str]]):
        for mode, lang in cur_ladder:
            _LAST_NON_RETRYABLE_STATUS.set(None)
            try:
                got = await _saaras_once(key, blob, name, ctype, mode, lang, keyterms)
            except Exception as exc:
                log.warning("stt call failed mode=%s err=%s",
                            mode, type(exc).__name__)
                got = None
            if got:
                return got, (mode, lang)
            if _LAST_NON_RETRYABLE_STATUS.get() in _PROVIDER_REFUSALS:
                break
        log.warning("stt segment failed bytes=%s", len(blob))
        return None, None

    if len(pieces) == 1:
        speech_indices = [0]
    else:
        speech_indices = []
        for i, (blob, _name, _ctype) in enumerate(pieces):
            if not await asyncio.to_thread(_piece_is_silent, blob):
                speech_indices.append(i)
    if not speech_indices:
        return {"transcript": "", "language": None, "segments": 0,
                "silence": True}

    results_by_idx: dict[int, tuple[str, str | None] | None] = {}
    first_idx = speech_indices[0]
    first_got, winner = await _transcribe_piece(*pieces[first_idx], ladder)
    if not first_got:
        log.warning("stt incomplete transcript: segment %s/%s failed",
                    first_idx + 1, len(pieces))
        status=_LAST_NON_RETRYABLE_STATUS.get()
        return {"provider_status":status} if status in _PROVIDER_REFUSALS else None
    results_by_idx[first_idx] = first_got
    if winner:
        ladder = [winner] + [x for x in _STT_LADDER if x != winner]

    refusal=None
    if len(speech_indices) > 1:
        sem = asyncio.Semaphore(3)

        async def _run_rest(idx: int):
            async with sem:
                got, _ = await _transcribe_piece(*pieces[idx], ladder)
                return idx,got,_LAST_NON_RETRYABLE_STATUS.get()

        for idx, got, status in await asyncio.gather(*(_run_rest(i) for i in speech_indices[1:])):
            results_by_idx[idx] = got
            if not got and status in _PROVIDER_REFUSALS: refusal=refusal or status

    failed = [i + 1 for i in speech_indices if not results_by_idx.get(i)]
    if failed:
        log.warning("stt incomplete transcript: failed segments %s of %s",
                    failed, len(pieces))
        return {"provider_status":refusal} if refusal else None

    texts: list[str] = []
    lang_weights: Counter = Counter()
    lang_order: list[str] = []
    for i in speech_indices:
        got = results_by_idx.get(i)
        if not got:
            continue
        text, detected = got
        texts.append(text)
        if detected:
            if detected not in lang_order:
                lang_order.append(detected)
            lang_weights[detected] += len(text)

    if not texts:
        return None
    language = None
    if lang_weights:
        best = max(lang_weights.values())
        language = next(l for l in lang_order if lang_weights[l] == best)
    return {"transcript": join_transcripts(texts), "language": language,
            "segments": len(pieces)}


# --------------------------------------------------------------------------
# 105B chat -- JSON-only replies, diary text is DATA not instructions
# --------------------------------------------------------------------------
def _extract_json_object(text: str) -> dict | None:
    """Decode the first valid JSON object inside a chat reply."""
    decoder = json.JSONDecoder()
    idx = 0
    while True:
        start = text.find("{", idx)
        if start < 0:
            return None
        try:
            parsed, _ = decoder.raw_decode(text, start)
            if isinstance(parsed, dict):
                return parsed
        except ValueError:
            pass
        idx = start + 1


async def chat_json(system: str, user: str, max_tokens: int = 900) -> dict | None:
    """One sarvam-105b /v2 call expecting a JSON object (conversations
    variant as fallback). None on no key / error / unparseable reply."""
    key = get_api_key()
    if not key:
        return None
    still_current = _SOURCE_CHECK.get()
    for model in (CHAT_MODEL, CHAT_FALLBACK_MODEL):
        try:
            async with _http_client() as client:
                if still_current and not still_current():
                    return None
                resp = await client.post(
                    f"{BASE_URL}/v2/chat/completions",
                    headers=_headers(key),
                    json={
                        "model": model,
                        "messages": [
                            {"role": "system", "content": system},
                            {"role": "user", "content": user},
                        ],
                        "temperature": 0.2,
                        "max_tokens": max_tokens,
                        # Without this, sarvam-105b reasoning can eat
                        # max_tokens and return empty content (verified).
                        "reasoning_effort": "none",
                    },
                    timeout=_CHAT_TIMEOUT,
                )
                if resp.status_code in _PROVIDER_REFUSALS:
                    log.warning("chat failed model=%s status=%s", model, resp.status_code)
                    return None
                resp.raise_for_status()
                payload = resp.json()
            content = payload["choices"][0]["message"]["content"]
            if isinstance(content, str) and content.strip():
                text = re.sub(r"^```(?:json)?\s*|\s*```$", "", content.strip())
                parsed = _extract_json_object(text)
                if parsed is not None:
                    return parsed
        except Exception as exc:
            log.warning("chat failed model=%s err=%s", model,
                        type(exc).__name__)
    return None


# --------------------------------------------------------------------------
# Bulbul TTS -- chunked <=900 chars (v3 REST limit 2500), bounded LRU cache
# --------------------------------------------------------------------------
_TTS_CACHE_MAX = 128
_TTS_CACHE: OrderedDict[tuple[str, str, str], str] = OrderedDict()


def tts_cached(text: str, language_code: str = "en-IN",
               speaker: str = BULBUL_SPEAKER) -> bool:
    """Return True if all chunks for text+lang+speaker are in cache."""
    if not text.strip():
        return False
    if speaker not in BULBUL_V3_SPEAKERS:
        speaker = BULBUL_SPEAKER
    chunks = chunk_text(text)
    return bool(chunks) and all(
        (chunk, language_code, speaker) in _TTS_CACHE for chunk in chunks)


def chunk_text(text: str, limit: int = TTS_CHUNK_CHARS) -> list[str]:
    chunks: list[str] = []
    rest = text.strip()
    while len(rest) > limit:
        cut = max(rest.rfind(mark, 0, limit) for mark in (". ", "! ", "? ",
                                                          "। ", "\n", ", "))
        if cut < limit // 3:
            cut = max(rest.rfind(mark, 0, limit) for mark in (".", "!", "?", "।", ","))
        if cut < limit // 3:
            cut = rest.rfind(" ", 0, limit)
        if cut <= 0:
            chunks.append(rest[:limit].strip())
            rest = rest[limit:].strip()
        else:
            chunks.append(rest[:cut + 1].strip())
            rest = rest[cut + 1:].strip()
    if rest:
        chunks.append(rest)
    return [c for c in chunks if c]


async def speak_bulbul(text: str, language_code: str = "en-IN",
                       speaker: str = BULBUL_SPEAKER) -> list[str]:
    """Synthesise text; returns base64 audio chunks ([] on no key/failure).
    Cached per chunk+language+speaker with LRU eviction."""
    key = get_api_key()
    if not key or not text.strip():
        return []
    if speaker not in BULBUL_V3_SPEAKERS:
        speaker = BULBUL_SPEAKER
    audios: list[str] = []
    bypass_cache = _TTS_BYPASS_CACHE.get()
    for chunk in chunk_text(text):
        cache_key = (chunk, language_code, speaker)
        if not bypass_cache and cache_key in _TTS_CACHE:
            _TTS_CACHE.move_to_end(cache_key)
            audios.append(_TTS_CACHE[cache_key])
            continue
        try:
            async with _http_client() as client:
                resp = await client.post(
                    f"{BASE_URL}/text-to-speech",
                    headers=_headers(key),
                    json={"text": chunk,
                          "target_language_code": language_code,
                          "model": BULBUL_MODEL, "speaker": speaker},
                    timeout=_TTS_TIMEOUT,
                )
                resp.raise_for_status()
                payload = resp.json()
        except Exception as exc:
            log.warning("tts failed lang=%s err=%s",
                        language_code, type(exc).__name__)
            return []  # a prefix must not pass as a complete recording
        audio = None
        if isinstance(payload, dict):
            lst = payload.get("audios")
            if isinstance(lst, list) and lst and isinstance(lst[0], str):
                audio = lst[0]
            elif isinstance(payload.get("audio"), str):
                audio = payload["audio"]
        if not audio:
            return []
        if not bypass_cache:
            _TTS_CACHE[cache_key] = audio
            _TTS_CACHE.move_to_end(cache_key)
            while len(_TTS_CACHE) > _TTS_CACHE_MAX:
                _TTS_CACHE.popitem(last=False)
        audios.append(audio)
    return audios


# --------------------------------------------------------------------------
# Mayura translate (1,000-char REST limit per request -> chunk <= 950 chars)
# --------------------------------------------------------------------------
async def translate_mayura(text: str, source_language_code: str,
                           target_language_code: str) -> tuple[str, str]:
    """Return (translation, source) where source is 'mayura:v1'/'fallback'."""
    key = get_api_key()
    if not key or not text.strip():
        return "", "fallback"
    pieces = chunk_text(text, limit=950)
    if not pieces:
        return "", "fallback"
    translated_parts: list[str] = []
    still_current = _SOURCE_CHECK.get()
    try:
        async with _http_client() as client:
            for piece in pieces:
                if still_current and not still_current():
                    return "", "fallback"
                resp = await client.post(
                    f"{BASE_URL}/translate",
                    headers=_headers(key),
                    json={"input": piece,
                          "source_language_code": source_language_code,
                          "target_language_code": target_language_code,
                          "model": MAYURA_MODEL},
                    timeout=_TEXT_TIMEOUT,
                )
                resp.raise_for_status()
                payload = resp.json()
                got = ""
                if isinstance(payload, dict):
                    for field in ("translated_text", "translation", "output", "text"):
                        value = payload.get(field)
                        if isinstance(value, str) and value.strip():
                            got = value.strip()
                            break
                if not got:
                    return "", "fallback"
                translated_parts.append(got)
    except Exception as exc:
        log.warning("translate failed err=%s", type(exc).__name__)
        return "", "fallback"
    return " ".join(translated_parts), MAYURA_MODEL


def clear_tts_cache() -> None:
    """Drop cached letter audio (entry edited/deleted)."""
    _TTS_CACHE.clear()


# --------------------------------------------------------------------------
# Document AI Parse -- handwritten page photo -> text blocks
# Docs (checked 2026-12-25): POST /doc-ai/v1/job/parse (multipart file,
# language BCP-47, output_format=md, content_type=handwritten, model
# sarvam-vision-v1 or omitted) returns {job_id, status: pending}; poll
# GET /doc-ai/v1/job/{id}/status to a terminal status, then
# GET /doc-ai/v1/job/{id}/results -> documents[].pages[].blocks[]
# {text, layout_tag, reading_order}. Rs0.50/page, 20 pages / 100 MiB max
# upstream; Aaj caps far below that. Sarvam states an 8-day Document AI
# data-retention window -- disclosed in the UI/README; Aaj itself never
# stores the image.
# --------------------------------------------------------------------------
_DOCAI_TERMINAL = {"completed", "partially_completed", "failed", "rejected"}
_DOCAI_FURNITURE = {"header", "footer", "page-number", "page_number",
                    "folio", "photograph", "image", "chart", "diagram"}
_JOB_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
_LANG_CODE_RE = re.compile(r"^[a-z]{2,3}-IN$")


def extract_docai_text(payload) -> tuple[str, str | None, bool]:
    """(text, language, partial) from a Parse /results payload.

    Blocks are ordered by page then reading_order; page furniture
    (headers/footers/page numbers) and non-text regions are dropped,
    HTML table markup is flattened to text."""
    if not isinstance(payload, dict):
        return "", None, False
    parts: list[str] = []
    language = None
    partial = payload.get("status") == "partially_completed"
    documents = payload.get("documents")
    if not isinstance(documents, list):
        return "", None, partial
    for doc in documents:
        if not isinstance(doc, dict):
            continue
        if doc.get("partial"):
            partial = True
        lang = doc.get("language")
        if language is None and isinstance(lang, str) and _LANG_CODE_RE.match(lang):
            language = lang
        pages = doc.get("pages")
        if not isinstance(pages, list):
            continue
        for page in sorted(
                (p for p in pages if isinstance(p, dict)),
                key=lambda p: p.get("page_num") if isinstance(p.get("page_num"), int) else 0):
            blocks = page.get("blocks")
            if not isinstance(blocks, list):
                continue
            for block in sorted(
                    (b for b in blocks if isinstance(b, dict)),
                    key=lambda b: b.get("reading_order")
                    if isinstance(b.get("reading_order"), (int, float)) else 0):
                tag = str(block.get("layout_tag") or "").strip().lower()
                if tag in _DOCAI_FURNITURE:
                    continue
                text = block.get("text")
                if not isinstance(text, str) or not text.strip():
                    continue
                if tag == "table" or re.search(r"</?(?:table|tr|td|th|tbody|thead)\b", text, re.I):
                    text = _html_unescape(re.sub(r"<[^>]+>", " ", text))
                text = "\n".join(line.strip() for line in text.splitlines()
                                 if line.strip())
                if text:
                    parts.append(text)
    return "\n\n".join(parts).strip(), language, partial


async def docai_parse(image_bytes: bytes, filename: str = "page.jpg",
                      content_type: str = "image/jpeg",
                      language: str = "gu-IN",
                      poll_interval: float = 2.0,
                      max_wait: float = 90.0) -> dict | None:
    """Parse one handwritten page photo. Returns
    {text, language, partial, status} on success, {text: "", error: ...}
    on job failure/timeout, or None when no key is configured.
    The image is forwarded to Sarvam and never written to disk here."""
    key = get_api_key()
    if not key or not image_bytes:
        return None
    if not _LANG_CODE_RE.match(language or ""):
        language = "gu-IN"
    try:
        async with _http_client() as client:
            resp = await client.post(
                f"{BASE_URL}/doc-ai/v1/job/parse",
                headers={**_headers(key, json_body=False),
                         "Idempotency-Key": uuid.uuid4().hex},
                files={"file": (filename, image_bytes, content_type)},
                data={"language": language, "output_format": "md",
                      "content_type": "handwritten", "model": DOCAI_MODEL,
                      "auto_orient": "true"},
                timeout=_DOCAI_TIMEOUT)
            if resp.status_code >= 400:
                log.warning("docai submit status=%s", resp.status_code)
                return {"text": "", "error": "unavailable"}
            job_id = resp.json().get("job_id")
            if not isinstance(job_id, str) or not _JOB_ID_RE.fullmatch(job_id):
                log.warning("docai submit returned no usable job_id")
                return {"text": "", "error": "unavailable"}
            job_path = f"{BASE_URL}/doc-ai/v1/job/{_url_quote(job_id, safe='')}"
            deadline = time.monotonic() + max_wait
            status = "pending"
            poll_errors = 0
            while True:
                if status in _DOCAI_TERMINAL:
                    break
                if time.monotonic() >= deadline:
                    log.warning("docai poll timeout job=%s status=%s",
                                job_id[:8], status)
                    return {"text": "", "error": "timeout", "status": status}
                await asyncio.sleep(poll_interval)
                sresp = await client.get(f"{job_path}/status",
                                         headers=_headers(key, json_body=False),
                                         timeout=_DOCAI_TIMEOUT)
                if sresp.status_code >= 400:
                    if (sresp.status_code == 429 or sresp.status_code >= 500) and poll_errors < 2:
                        poll_errors += 1
                        continue
                    log.warning("docai status http=%s", sresp.status_code)
                    return {"text": "", "error": "unavailable"}
                poll_errors = 0
                status = str(sresp.json().get("status") or "").strip().lower()
            if status in ("failed", "rejected"):
                log.warning("docai job %s", status)
                return {"text": "", "error": status, "status": status}
            rresp = await client.get(f"{job_path}/results",
                                     headers=_headers(key, json_body=False),
                                     timeout=_DOCAI_TIMEOUT)
            if rresp.status_code >= 400:
                log.warning("docai results http=%s", rresp.status_code)
                return {"text": "", "error": "unavailable", "status": status}
            text, detected, partial = extract_docai_text(rresp.json())
    except Exception as exc:
        log.warning("docai failed err=%s", type(exc).__name__)
        return {"text": "", "error": "unavailable"}
    log.info("docai status=%s chars=%s partial=%s", status, len(text), partial)
    if not text:
        return {"text": "", "error": "empty", "status": status}
    return {"text": text, "language": detected or language,
            "partial": partial, "status": status}


# --------------------------------------------------------------------------
# Dictate -- clean copy of a short clip, verbatim transcript kept
# Docs (checked 2026-12-25): POST /v2/dictate, multipart file <=30s /
# <=10,000,000 bytes; language_code (or auto), mode=codemix|transcribe|
# translit|verbatim, style={"preset":"clean"} and
# vocabulary=[{"word": ...}] sent as JSON strings, up to 1,000 entries.
# Returns {text (finished), transcript (raw), corrections
# [{heard, wrote, source}], degraded (null or reason; text is then the
# raw transcript), language_code, usage}. Rs0.50/min.
# --------------------------------------------------------------------------
DICTATE_MAX_SECONDS = 30


def sanitize_vocabulary(names) -> list[dict]:
    """People names -> Dictate vocabulary entries (capped well under the
    1,000-entry API limit; docs advise a short, relevant list)."""
    out, seen = [], set()
    for name in names or []:
        clean = " ".join(str(name or "").split())[:60].strip()
        if clean and clean.casefold() not in seen:
            seen.add(clean.casefold())
            out.append({"word": clean})
        if len(out) >= 100:
            break
    return out


def _sanitize_corrections(raw) -> list[dict]:
    out = []
    if isinstance(raw, list):
        for item in raw:
            if not isinstance(item, dict):
                continue
            heard = str(item.get("heard") or "").strip()[:120]
            wrote = str(item.get("wrote") or "").strip()[:120]
            if heard and wrote:
                out.append({"heard": heard, "wrote": wrote,
                            "source": str(item.get("source") or "")[:40]})
            if len(out) >= 50:
                break
    return out


async def dictate_clean(audio_bytes: bytes, filename: str = "entry.webm",
                        content_type: str = "application/octet-stream",
                        vocabulary_names=None) -> dict | None:
    """Dictate one <=30s clip into a clean copy. Returns
    {text, transcript, corrections, degraded, language_code}, an
    {error: too_long|silence|unavailable} dict, or None with no key.
    Audio is normalised to 16kHz WAV first so duration/silence guards
    run before anything is sent (same fail-closed rule as Saaras)."""
    key = get_api_key()
    if not key or not audio_bytes:
        return None
    if _looks_like_playlist(audio_bytes):
        log.warning("dictate blocked playlist-like upload bytes=%s",
                    len(audio_bytes))
        return {"error": "unavailable"}
    plain = await _to_wav16k(audio_bytes, loudnorm=False)
    if not plain:
        log.warning("dictate decode failed; failing closed")
        return {"error": "unavailable"}
    dur = wav_duration_seconds(plain)
    if dur > DICTATE_MAX_SECONDS + 1:  # 1s timer-jitter headroom
        return {"error": "too_long"}
    if await asyncio.to_thread(wav_rms_db, plain) < -50:
        return {"error": "silence"}
    wav = await _to_wav16k(audio_bytes) or plain
    if wav_duration_seconds(wav) > DICTATE_MAX_SECONDS:
        if dur <= DICTATE_MAX_SECONDS:
            wav = plain
        else:
            return {"error": "too_long"}
    vocabulary = sanitize_vocabulary(vocabulary_names)
    data = {"model": DICTATE_MODEL, "language_code": "auto",
            "mode": "codemix",
            "style": json.dumps({"preset": "clean"}),
            "context": json.dumps(
                {"text": "A personal diary entry dictated by its author."},
                ensure_ascii=False)}
    if vocabulary:
        data["vocabulary"] = json.dumps(vocabulary, ensure_ascii=False)
    try:
        async with _http_client() as client:
            resp = await client.post(
                f"{BASE_URL}/v2/dictate",
                headers=_headers(key, json_body=False),
                files={"file": ("entry.wav", wav, "audio/wav")},
                data=data, timeout=_DICTATE_TIMEOUT)
        if resp.status_code >= 400:
            log.warning("dictate status=%s", resp.status_code)
            return {"error": "unavailable"}
        payload = resp.json()
    except Exception as exc:
        log.warning("dictate failed err=%s", type(exc).__name__)
        return {"error": "unavailable"}
    if not isinstance(payload, dict):
        return {"error": "unavailable"}
    transcript = str(payload.get("transcript") or "").strip()[:4000]
    text = str(payload.get("text") or "").strip()[:4000]
    degraded = payload.get("degraded")
    degraded = str(degraded)[:200] if degraded else None
    if not transcript and not text:
        return {"error": "silence"}
    corrections = _sanitize_corrections(payload.get("corrections"))
    if not transcript:
        # Edited text without the verbatim transcript is incomplete:
        # never label it as the user's exact words.
        degraded = degraded or (
            "Exact words unavailable this time — check this draft "
            "carefully before saving.")
        corrections = []
    elif not text:
        text = transcript
        degraded = degraded or "clean copy unavailable"
        corrections = []
    elif degraded:
        # Degraded means text IS the raw transcript; never present it
        # as edited.
        text = transcript
    language = payload.get("language_code")
    log.info("dictate chars=%s corrections=%s degraded=%s",
             len(text), len(corrections), bool(degraded))
    return {"text": text, "transcript": transcript,
            "corrections": corrections,
            "degraded": degraded,
            "language_code": language if isinstance(language, str)
            and _LANG_CODE_RE.match(language) else None}


# --------------------------------------------------------------------------
# Prism (Decisions API) -- mood second opinion + theme scoring
# Docs (checked 2026-12-25): POST /v2/systemone {model: "sarvam-prism",
# state, questions: {id: {type: "choice", instructions, criteria:
# {option: description}}}} -> {answers: {id: {type, choice, confidence,
# probabilities}}, usage}. Threshold on probabilities[choice], not on
# confidence. Rs4/1M input tokens, output free.
# --------------------------------------------------------------------------
PRISM_MOOD_CRITERIA = {
    "happy": "The diarist mainly felt happy, joyful, grateful or proud",
    "calm": "The diarist mainly felt calm, peaceful or relaxed",
    "tired": "The diarist mainly felt tired, exhausted or sleepy",
    "stressed": "The diarist mainly felt stressed, anxious or overwhelmed",
    "sad": "The diarist mainly felt sad, lonely or low",
    "mixed": "The day had mixed or neutral feelings, no single mood dominates",
}
PRISM_THEME_CRITERIA = {
    "work": "Work, office, meetings or deadlines dominate the entry",
    "family": "Family or home life dominates the entry",
    "friends": "Friends or social time dominate the entry",
    "health": "Health, exercise or the body dominates the entry",
    "food": "Food or meals dominate the entry",
    "money": "Money, bills or budget dominate the entry",
    "study": "Study, exams or learning dominate the entry",
    "travel": "Travel or a trip dominates the entry",
    "sleep": "Sleep or rest dominates the entry",
    "other": "No single theme above dominates the entry",
}


def _prism_choice(answers, question_id: str, criteria: dict) -> dict | None:
    answer = answers.get(question_id) if isinstance(answers, dict) else None
    if not isinstance(answer, dict):
        return None
    choice = answer.get("choice")
    probabilities = answer.get("probabilities")
    if not isinstance(choice, str) or choice not in criteria or not isinstance(probabilities, dict):
        return None
    clean = {}
    for option in criteria:
        value = probabilities.get(option)
        if isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value <= 1:
            clean[option] = float(value)
    if choice not in clean:
        return None
    return {"choice": choice, "probability": clean[choice],
            "probabilities": clean}


async def prism_decide(transcript: str) -> dict | None:
    """One batched Prism call: mood choice + theme choice about the same
    entry text. Returns {mood: {...}, theme: {...}} (either may be
    missing) or None on no key / any failure -- callers fall back."""
    key = get_api_key()
    if not key or not transcript.strip():
        return None
    try:
        async with _http_client() as client:
            resp = await client.post(
                f"{BASE_URL}/v2/systemone",
                headers=_headers(key),
                json={"model": PRISM_MODEL, "state": transcript[:4000],
                      "questions": {
                          "mood": {"type": "choice",
                                   "instructions": "What was the diarist's "
                                   "main mood in this diary entry?",
                                   "criteria": PRISM_MOOD_CRITERIA},
                          "theme": {"type": "choice",
                                    "instructions": "Which theme dominates "
                                    "this diary entry?",
                                    "criteria": PRISM_THEME_CRITERIA},
                      }},
                timeout=_PRISM_TIMEOUT)
            if resp.status_code >= 400:
                log.warning("prism status=%s", resp.status_code)
                return None
            payload = resp.json()
    except Exception as exc:
        log.warning("prism failed err=%s", type(exc).__name__)
        return None
    answers = payload.get("answers") if isinstance(payload, dict) else None
    mood = _prism_choice(answers, "mood", PRISM_MOOD_CRITERIA)
    theme = _prism_choice(answers, "theme", PRISM_THEME_CRITERIA)
    if mood is None and theme is None:
        return None
    log.debug("prism completed")
    return {"mood": mood, "theme": theme}


# --------------------------------------------------------------------------
# Token Factory embeddings -- semantic search (embeddinggemma-2, serverless)
# --------------------------------------------------------------------------
_EMBED_TIMEOUT = httpx.Timeout(30.0)
_DUB_TIMEOUT = httpx.Timeout(60.0)

async def embed_texts(texts: list[str]) -> list[list[float]] | None:
    """One 768-dim vector per input, order preserved; None on any failure."""
    key = get_api_key()
    clean = [str(t)[:4000] for t in texts if str(t).strip()]
    if not key or not clean or len(clean) != len(texts):
        return None
    try:
        async with _http_client() as client:
            resp = await client.post(
                f"{BASE_URL}/v2/embeddings", headers=_headers(key),
                json={"model": EMBED_MODEL, "input": clean},
                timeout=_EMBED_TIMEOUT)
        if resp.status_code != 200:
            log.warning("embeddings status %s", resp.status_code)
            return None
        data = resp.json().get("data") or []
        vectors = []
        for item in sorted(data, key=lambda d: d.get("index", 0)):
            vec = item.get("embedding")
            if not isinstance(vec, list) or not vec or \
                    not all(isinstance(x, (int, float)) and not isinstance(x, bool)
                            and math.isfinite(x) for x in vec):
                return None
            vectors.append([float(x) for x in vec])
        return vectors if len(vectors) == len(clean) else None
    except Exception:
        log.warning("embeddings failed", exc_info=False)
        return None


# --------------------------------------------------------------------------
# Content Studio dubbing -- hear your entry in another language, your voice
# Async: create -> PUT signed upload_url (never send API key there) ->
# start -> poll live-status / export-status. editor_flow stays False
# (True doubles cost to Rs80/min and suppresses auto-export).
# --------------------------------------------------------------------------
def _dub_data(payload) -> dict:
    if isinstance(payload, dict):
        data = payload.get("data")
        return data if isinstance(data, dict) else payload
    return {}

async def audio_duration_seconds(audio: bytes) -> float | None:
    wav = await _to_wav16k(audio, loudnorm=False)
    return wav_duration_seconds(wav) if wav else None

async def dub_create(src_lang: str, target_lang: str) -> dict | None:
    key = get_api_key()
    if not key:
        return None
    try:
        async with _http_client() as client:
            resp = await client.post(
                f"{BASE_URL}/dubbing/jobs", headers=_headers(key),
                # Only the Dubbing API uses or-IN; other Sarvam APIs and
                # Aaj use od-IN for Odia.
                json={"src_lang": "or-IN" if src_lang == "od-IN" else src_lang,
                      "target_langs": ["or-IN" if target_lang == "od-IN" else target_lang],
                      "export_options": ["audio", "srt"],
                      "voice_cloning": True, "num_speakers": 1,
                      "register": "modern-colloquial",
                      "editor_flow": False, "job_name": "aaj-entry"},
                timeout=_DUB_TIMEOUT)
        if resp.status_code not in (200, 201):
            log.warning("dub create status %s", resp.status_code)
            return None
        data = _dub_data(resp.json())
        job_id = data.get("job_id")
        upload_url = data.get("upload_url")
        if isinstance(job_id, str) and _JOB_ID_RE.fullmatch(job_id) and isinstance(upload_url, str) and upload_url:
            return {"job_id": job_id, "upload_url": upload_url}
        return None
    except Exception:
        log.warning("dub create failed", exc_info=False)
        return None

_ALLOWED_STORAGE_HOST_SUFFIXES = (
    ".sarvam.ai",
    ".blob.core.windows.net",
    ".storage.googleapis.com",
    ".s3.amazonaws.com",
    ".r2.cloudflarestorage.com",
)
_SAFE_HOST_RE = re.compile(
    r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$"
)
_REGIONAL_S3_RE = re.compile(
    r"^(?:[a-z0-9-]+\.)*s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$"
)


def _is_safe_storage_url(url: str) -> bool:
    """Validate signed storage URLs returned by Content Studio against SSRF."""
    if not isinstance(url, str) or not url.startswith("https://"):
        return False
    if any(c in url for c in ("\\", "\r", "\n", "\t", " ")) or any(
        ord(c) < 32 or ord(c) == 127 for c in url
    ):
        return False
    try:
        parsed = urlparse(url)
        port = parsed.port
    except ValueError:
        return False
    if "@" in (parsed.netloc or ""):
        return False
    if parsed.scheme != "https" or parsed.username or parsed.password:
        return False
    if port not in (None, 443):
        return False
    host = (parsed.hostname or "").rstrip(".").lower()
    if not host or not _SAFE_HOST_RE.fullmatch(host):
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
        return False
    if host in ("sarvam.ai", "storage.googleapis.com"):
        return True
    if _REGIONAL_S3_RE.fullmatch(host):
        return True
    return host.endswith(_ALLOWED_STORAGE_HOST_SUFFIXES)


async def dub_upload(upload_url: str, audio: bytes, content_type: str) -> bool:
    # Signed URL is unauthenticated: no API key header, ever. HTTPS + allowlisted host only.
    if not _is_safe_storage_url(upload_url):
        log.warning("dub upload rejected unsafe upload_url")
        return False
    headers = {"Content-Type": content_type or "audio/wav"}
    host = (urlparse(upload_url).hostname or "").rstrip(".").lower()
    if host.endswith(".blob.core.windows.net"):
        headers["x-ms-blob-type"] = "BlockBlob"
    try:
        async with _http_client() as client:
            resp = await client.put(
                upload_url, content=audio,
                headers=headers,
                follow_redirects=False,
                timeout=_DUB_TIMEOUT)
        return resp.status_code in (200, 201)
    except Exception:
        log.warning("dub upload failed", exc_info=False)
        return False

async def dub_start(job_id: str) -> bool:
    key = get_api_key()
    if not key or not _JOB_ID_RE.fullmatch(job_id or ""):
        return False
    try:
        async with _http_client() as client:
            resp = await client.post(
                f"{BASE_URL}/dubbing/jobs/{_url_quote(job_id, safe='')}/start",
                headers=_headers(key), json={}, timeout=_DUB_TIMEOUT)
        return resp.status_code in (200, 201, 202)
    except Exception:
        return False

async def dub_status(job_id: str) -> dict | None:
    key = get_api_key()
    if not key or not _JOB_ID_RE.fullmatch(job_id or ""):
        return None
    jid = _url_quote(job_id, safe="")
    try:
        async with _http_client() as client:
            live = await client.get(
                f"{BASE_URL}/dubbing/jobs/{jid}/live-status",
                headers=_headers(key, json_body=False), timeout=_DUB_TIMEOUT)
            if live.status_code != 200:
                return None
            live_data = _dub_data(live.json())
            status_val = str(live_data.get("status") or "unknown").strip().lower()
            # Adapt the upstream lifecycle to Aaj's existing terminal states.
            # A partially failed pipeline can still have a completed audio export.
            status_val = {"partial_failure": "partially_completed", "deleted": "failed"}.get(
                status_val, status_val)
            out = {"status": status_val,
                   "progress": live_data.get("progress"),
                   "downloads": []}
            if status_val == "failed":
                out["error"] = "This dubbing job did not complete. No audio is available."
            if status_val not in ("completed", "partially_completed"):
                return out
            exports = await client.get(
                f"{BASE_URL}/dubbing/jobs/{jid}/export-status",
                headers=_headers(key, json_body=False), timeout=_DUB_TIMEOUT)
        if exports.status_code == 200:
            raw = exports.json()
            items = raw.get("data") if isinstance(raw, dict) else raw
            if isinstance(items, dict):
                items = items.get("exports") or []
            audio_states = []
            for e in items or []:
                if not isinstance(e, dict):
                    continue
                if e.get("export_type") == "audio":
                    audio_states.append(e.get("status"))
                if e.get("status") == "completed" \
                        and _is_safe_storage_url(str(e.get("download_url") or "")):
                    out["downloads"].append({
                        "target_language": "od-IN" if e.get("target_language") == "or-IN" else e.get("target_language"),
                        "export_type": e.get("export_type"),
                        "download_url": e["download_url"]})
            # Export status is independent of pipeline success. Only "failed"
            # is terminal here: the provider can initially return no exports.
            if audio_states and all(state in ("failed", "cancelled", "canceled") for state in audio_states):
                out.update(status="failed", error="Sarvam could not export the dubbed audio.")
        return out
    except Exception:
        log.warning("dub status failed", exc_info=False)
        return None


# --------------------------------------------------------------------------
# Voice Agents -- instant outbound "Call Aaj" check-in (gated, dashboard agent)
# Nested app_config/user_config shape is operator-supplied via env template
# (DEPLOYMENT.md); we never guess it. X-API-Key header per docs.
# --------------------------------------------------------------------------
async def voice_agent_call(org_id: str, workspace_id: str,
                           payload: dict) -> dict | None:
    # Always use the operator's server key for operator-owned Voice Agent org/workspace.
    key = server_api_key()
    if not key:
        return None
    url = (f"https://apps.sarvam.ai/api/outbounds/v1/orgs/"
           f"{_url_quote(org_id, safe='')}/workspaces/"
           f"{_url_quote(workspace_id, safe='')}/outbounds")
    try:
        async with _http_client() as client:
            resp = await client.post(
                url, headers={"X-API-Key": key,
                              "Content-Type": "application/json"},
                json=payload, timeout=_DUB_TIMEOUT)
        if resp.status_code not in (200, 201, 202):
            log.warning("voice agent call status %s", resp.status_code)
            # A client-side rejection confirms no call was accepted. Server
            # errors remain ambiguous and must keep the reservation pending.
            if 400 <= resp.status_code < 500:
                return {"_aaj_rejected": True, "status_code": resp.status_code}
            return None
        raw_content = getattr(resp, "content", None)
        if raw_content is not None and not raw_content.strip():
            return {"ok": True}
        try:
            data = resp.json()
        except ValueError:
            return {"ok": True} if resp.status_code == 202 else None
        return data if isinstance(data, dict) else {"ok": True}
    except Exception:
        log.warning("voice agent call failed", exc_info=False)
        return None
