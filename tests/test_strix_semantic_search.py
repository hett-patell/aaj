"""Deterministic dispatch/privacy regressions using only a fake embed provider."""
from contextlib import closing

import pytest

from server import app as m
from tests.conftest import make_entry


def _search(client, owner, *, consent=True, query="orchard"):
    response = client.post("/api/search/semantic", headers=owner,
                           json={"query": query, "consent": consent})
    assert response.status_code == 200, response.text
    return response.json()


def _cache_count(owner):
    with closing(m._db()) as conn:
        return conn.execute(
            "SELECT COUNT(*) FROM entry_embeddings WHERE device_id=?",
            (owner["X-Device-Id"],)).fetchone()[0]


def _diary(client, owner, count):
    return [make_entry(client, owner, f"Fictional orchard entry {i:03d}.")
            for i in range(count)]


def test_meaning_requires_explicit_consent_before_provider_or_cache(client, device_a, monkeypatch):
    _diary(client, device_a, 1)
    monkeypatch.setenv("SARVAM_API_KEY", "fixture-key")
    calls = []

    async def embedding(texts):
        calls.append(texts)
        return [[1., 0.] for _ in texts]

    monkeypatch.setattr(m.sarvam_client, "embed_texts", embedding)
    for payload in ({"query": "orchard"}, {"query": "orchard", "consent": False}):
        r = client.post("/api/search/semantic", headers=device_a, json=payload)
        assert r.status_code == 200 and r.json()["mode"] == "keyword"
        assert len(r.json()["results"]) == 1
    assert calls == [] and _cache_count(device_a) == 0
    r = client.post("/api/search/semantic", headers=device_a,
                    json={"query": "orchard", "consent": "yes"})
    assert r.status_code == 422 and calls == []
    assert _search(client, device_a)["mode"] == "semantic"
    assert len(calls) == 2 and _cache_count(device_a) == 1
    # Cached vectors don't imply consent for later queries.
    assert _search(client, device_a, consent=False)["mode"] == "keyword"
    assert len(calls) == 2


@pytest.mark.parametrize("during", ["query", "first batch"])
def test_erase_all_stops_next_dispatch_and_returns_fresh_results(client, device_a, device_b, monkeypatch, during):
    _diary(client, device_a, 66 if during == "first batch" else 2)
    _diary(client, device_b, 1)
    owner = device_a["X-Device-Id"]
    monkeypatch.setenv("SARVAM_API_KEY", "fixture-key")
    calls = []

    async def embedding(texts):
        calls.append(texts)
        if len(calls) == (1 if during == "query" else 2):
            assert m.delete_all_entries(owner)["ok"]
        return [[1., 0.] for _ in texts]

    monkeypatch.setattr(m.sarvam_client, "embed_texts", embedding)
    result = _search(client, device_a)
    assert result == {"mode": "keyword", "results": []}
    assert len(calls) == (1 if during == "query" else 2)
    if during == "first batch":
        assert len(calls[1]) == 64
    assert _cache_count(device_a) == 0
    assert len(_search(client, device_b, consent=False)["results"]) == 1


@pytest.mark.parametrize("change", ["edit", "delete"])
def test_individual_change_during_query_never_sends_old_text(client, device_a, monkeypatch, change):
    entry = _diary(client, device_a, 1)[0]
    owner = device_a["X-Device-Id"]
    monkeypatch.setenv("SARVAM_API_KEY", "fixture-key")
    monkeypatch.setattr(m, "count_if_live", lambda _req: False)
    calls = []

    async def embedding(texts):
        calls.append(texts)
        if len(calls) == 1:
            if change == "delete":
                assert m.delete_entry(entry["id"], owner)["ok"]
            else:
                await m.patch_entry(m.EntryPatch(transcript="Edited fictional memory.", expected_revision=entry["revision"]), None,
                                    entry["id"], owner)
        return [[1., 0.] for _ in texts]

    monkeypatch.setattr(m.sarvam_client, "embed_texts", embedding)
    assert _search(client, device_a) == {"mode": "keyword", "results": []}
    assert len(calls) == 1 and _cache_count(device_a) == 0


def test_edit_between_batches_stops_old_text_and_uses_current_keyword(client, device_a, monkeypatch):
    oldest = _diary(client, device_a, 66)[0]
    owner = device_a["X-Device-Id"]
    monkeypatch.setenv("SARVAM_API_KEY", "fixture-key")
    monkeypatch.setattr(m, "count_if_live", lambda _req: False)
    calls = []

    async def embedding(texts):
        calls.append(texts)
        if len(calls) == 2:
            await m.patch_entry(m.EntryPatch(transcript="Edited orchard memory.", expected_revision=oldest["revision"]), None,
                                oldest["id"], owner)
        return [[1., 0.] for _ in texts]

    monkeypatch.setattr(m.sarvam_client, "embed_texts", embedding)
    result = _search(client, device_a, query="Edited orchard")
    assert result["mode"] == "keyword"
    assert [e["entry"]["transcript"] for e in result["results"]] == ["Edited orchard memory."]
    assert len(calls) == 2 and len(calls[1]) == 64
    assert all("entry 000" not in doc for docs in calls for doc in docs)
    assert _cache_count(device_a) == 0


def test_edit_after_doc_dispatch_prevents_stale_cache_and_response(client, device_a, monkeypatch):
    entry = _diary(client, device_a, 1)[0]
    owner = device_a["X-Device-Id"]
    monkeypatch.setenv("SARVAM_API_KEY", "fixture-key")
    monkeypatch.setattr(m, "count_if_live", lambda _req: False)
    calls = []

    async def embedding(texts):
        calls.append(texts)
        if len(calls) == 2:
            await m.patch_entry(m.EntryPatch(transcript="Edited orchard memory.", expected_revision=entry["revision"]), None,
                                entry["id"], owner)
        return [[1., 0.] for _ in texts]

    monkeypatch.setattr(m.sarvam_client, "embed_texts", embedding)
    result = _search(client, device_a)
    assert result["mode"] == "keyword"
    assert [e["entry"]["transcript"] for e in result["results"]] == ["Edited orchard memory."]
    assert len(calls) == 2 and _cache_count(device_a) == 0


def test_cached_query_failure_after_erase_returns_no_stale_keyword(client, device_a, monkeypatch):
    _diary(client, device_a, 1)
    owner = device_a["X-Device-Id"]
    monkeypatch.setenv("SARVAM_API_KEY", "fixture-key")

    async def initial(texts):
        return [[1., 0.] for _ in texts]

    monkeypatch.setattr(m.sarvam_client, "embed_texts", initial)
    assert _search(client, device_a)["mode"] == "semantic"
    assert _cache_count(device_a) == 1
    calls = []

    async def racing_cached(texts):
        calls.append(texts)
        assert m.delete_all_entries(owner)["ok"]
        return None

    monkeypatch.setattr(m.sarvam_client, "embed_texts", racing_cached)
    assert _search(client, device_a) == {"mode": "keyword", "results": []}
    assert len(calls) == 1 and _cache_count(device_a) == 0


def test_delete_during_document_quota_check_does_not_dispatch_docs(client, device_a, monkeypatch):
    _diary(client, device_a, 1)
    owner = device_a["X-Device-Id"]
    monkeypatch.setenv("SARVAM_API_KEY", "fixture-key")
    calls, quotas = [], []

    async def embedding(texts):
        calls.append(texts)
        return [[1., 0.] for _ in texts]

    def quota(_req, units=1):
        quotas.append(units)
        if len(quotas) == 2:
            m.delete_all_entries(owner)

    monkeypatch.setattr(m.sarvam_client, "embed_texts", embedding)
    monkeypatch.setattr(m, "check_and_count", quota)
    assert _search(client, device_a) == {"mode": "keyword", "results": []}
    assert len(calls) == 1 and _cache_count(device_a) == 0


def test_source_revision_change_even_with_same_text_stops_dispatch(client, device_a, monkeypatch):
    """Conservative source version guard includes revisions in migrated DBs."""
    entry = _diary(client, device_a, 1)[0]
    owner = device_a["X-Device-Id"]
    with closing(m._db()) as conn:
        if "revision" not in {r[1] for r in conn.execute("PRAGMA table_info(entries)")}:
            conn.execute("ALTER TABLE entries ADD COLUMN revision INTEGER NOT NULL DEFAULT 0")
            conn.commit()
    monkeypatch.setenv("SARVAM_API_KEY", "fixture-key")
    calls = []

    async def embedding(texts):
        calls.append(texts)
        if len(calls) == 1:
            with closing(m._db()) as conn:
                conn.execute("UPDATE entries SET revision=revision+1 WHERE device_id=? AND id=?",
                             (owner, entry["id"]))
                conn.commit()
        return [[1., 0.] for _ in texts]

    monkeypatch.setattr(m.sarvam_client, "embed_texts", embedding)
    result = _search(client, device_a)
    assert result["mode"] == "keyword" and len(result["results"]) == 1
    assert len(calls) == 1 and _cache_count(device_a) == 0


def test_delete_after_cache_commit_before_return_discards_scored_snapshot(client, device_a, monkeypatch):
    _diary(client, device_a, 1)
    owner = device_a["X-Device-Id"]
    monkeypatch.setenv("SARVAM_API_KEY", "fixture-key")
    original = m._persist_embedding_batch

    async def embedding(texts):
        return [[1., 0.] for _ in texts]

    def persist_then_delete(*args, **kwargs):
        wrote = original(*args, **kwargs)
        assert wrote
        assert m.delete_all_entries(owner)["ok"]
        return wrote

    monkeypatch.setattr(m.sarvam_client, "embed_texts", embedding)
    monkeypatch.setattr(m, "_persist_embedding_batch", persist_then_delete)
    assert _search(client, device_a) == {"mode": "keyword", "results": []}
    assert _cache_count(device_a) == 0
