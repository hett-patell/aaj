"""The audio endpoint either preserves the whole accepted transcript or refuses atomically."""
import pytest

from server import sarvam_client


@pytest.mark.parametrize("count,expected_status", [(4015, 200), (12000, 200), (12001, 413)])
def test_audio_transcript_bound_never_silently_truncates(client, device_a, monkeypatch, count, expected_status):
    monkeypatch.setenv("SARVAM_API_KEY", "fixture-only")
    monkeypatch.setenv("AAJ_PRISM_ENABLED", "0")
    text = "અ" * (count-4) + " tail"
    # Four final characters fit exactly at the boundary after trimming no words.
    text = text[:-1]
    assert len(text) == count and text.endswith("tai")

    async def speech(*args, **kwargs):
        return {"transcript": text, "language": "gu-IN"}

    async def unavailable(*args, **kwargs):
        return None

    monkeypatch.setattr(sarvam_client, "transcribe_saaras", speech)
    monkeypatch.setattr(sarvam_client, "chat_json", unavailable)
    resp = client.post("/api/entries/audio", headers=device_a,
                       files={"audio": ("synthetic.wav", b"x" * 4096, "audio/wav")},
                       data={"delete_generation": "0", "duration_ms": "10000", "client_id": f"long-{count}"})
    assert resp.status_code == expected_status, resp.text
    rows = client.get("/api/entries?include_sample=0", headers=device_a).json()["entries"]
    if expected_status == 200:
        assert resp.json()["entry"]["transcript"] == text
        assert [row["transcript"] for row in rows] == [text]
    else:
        assert rows == []
        assert "No entry was saved" in resp.json()["detail"]
