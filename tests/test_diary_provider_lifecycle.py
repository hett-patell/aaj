"""Diary reads must stop sending and returning content when their sources disappear."""
import json
from contextlib import closing

import httpx
import pytest

from server import app as diary
from tests.conftest import make_entry
from tests.test_recovery_acceptance import install_fixture


@pytest.mark.parametrize("during", ["filter", "answer", "answer retry"])
def test_ask_stops_at_wipe(client, device_a, monkeypatch, during):
    entry = make_entry(client, device_a, "Rohan brought a pencil.")
    owner = device_a["X-Device-Id"]
    monkeypatch.setenv("SARVAM_API_KEY", "test-placeholder")
    requests = []

    def respond(request):
        system, prompt = [m["content"] for m in json.loads(request.content)["messages"]]
        requests.append(prompt)
        if system == diary._ASK_FILTER_SYSTEM:
            if during == "filter":
                diary.delete_all_entries(owner)
            result = {"person": "Rohan"}
        else:
            if len(requests) == 2:
                diary.delete_all_entries(owner)
                if during == "answer retry":
                    return httpx.Response(503)
            result = {"found": True, "evidence": [
                {"id": entry["id"], "quote": entry["transcript"]}]}
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(result)}}]})

    install_fixture(monkeypatch, respond)
    response = client.post("/api/ask", headers=device_a, json={"question": "Rohan"})
    assert client.get("/api/export", headers=device_a).json()["entries"] == []
    assert len(requests) == (1 if during == "filter" else 2)
    assert response.status_code == 200
    assert response.json()["no_match"] and response.json()["citations"] == []
    assert entry["transcript"] not in response.text


@pytest.mark.parametrize("change", ["wipe", "delete", "edit"])
@pytest.mark.parametrize("during", ["first", "last"])
def test_translation_discards_stale_chunks(client, device_a, monkeypatch, change, during):
    text = ("Blue sky. " * 100 if during == "first" else "") + "Final sentence."
    entry = make_entry(client, device_a, text, language="en-IN")
    owner = device_a["X-Device-Id"]
    monkeypatch.setenv("SARVAM_API_KEY", "test-placeholder")
    chunks = []

    def respond(request):
        chunks.append(json.loads(request.content)["input"])
        if len(chunks) == 1:
            if change == "wipe":
                diary.delete_all_entries(owner)
            elif change == "delete":
                diary.delete_entry(entry["id"], owner)
            else:
                with closing(diary._db()) as conn:
                    conn.execute("UPDATE entries SET transcript=?, revision=revision+1 WHERE id=?",
                                 ("Changed text.", entry["id"]))
                    conn.commit()
        return httpx.Response(200, json={"translated_text": "Old translation."})

    install_fixture(monkeypatch, respond)
    response = client.get(f"/api/entries/{entry['id']}/translation?to=hi-IN", headers=device_a)
    assert len(chunks) == 1
    assert response.status_code == 409
    assert "Old translation." not in response.text


@pytest.mark.parametrize("text", ["Blue sky. " * 400 + "Final sentence.", "અ" * 11999 + "ક"],
                         ids=["past-4000", "full-12000"])
def test_translation_sends_complete_entry_in_order(client, device_a, monkeypatch, text):
    entry = make_entry(client, device_a, text)
    monkeypatch.setenv("SARVAM_API_KEY", "test-placeholder")
    chunks = []

    def respond(request):
        piece = json.loads(request.content)["input"]
        chunks.append(piece)
        return httpx.Response(200, json={"translated_text": f"Part {len(chunks)}."})

    install_fixture(monkeypatch, respond)
    response = client.get(f"/api/entries/{entry['id']}/translation?to=hi-IN", headers=device_a)
    assert response.status_code == 200
    assert chunks and all(0 < len(chunk) <= 950 for chunk in chunks)
    assert (" " if " " in text else "").join(chunks) == text
    assert response.json()["translation"] == " ".join(f"Part {i + 1}." for i in range(len(chunks)))
