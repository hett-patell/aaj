"""Regression cases for Strix #5/#7; only disposable databases and mock analysis."""
import asyncio
import concurrent.futures
import os
import sqlite3
import threading
from contextlib import closing
from pathlib import Path

from fastapi.testclient import TestClient

from server import app as m
from tests.conftest import make_entry


def _path():
    return m._db_path()


def _read(client, headers):
    return client.get("/api/entries?include_sample=0", headers=headers)


def _save(client, headers):
    return client.post("/api/entries/text", headers=headers, json={
        "transcript": "Must not appear in a replacement database.", "delete_generation": 0,
    })


def test_missing_database_never_recreated_by_request(client, device_a):
    e = make_entry(client, device_a, "Synthetic original diary.")
    original = _path()
    moved = original.with_name("moved.db")
    original.rename(moved)
    try:
        assert client.get("/health").status_code == 503
        assert _read(client, device_a).status_code == 503
        assert _save(client, device_a).status_code == 503
        assert client.get("/api/entries/generation", headers=device_a).status_code == 503
        assert client.get("/api/export?format=json", headers=device_a).status_code == 503
        assert not original.exists()
        with closing(sqlite3.connect(moved)) as conn:
            assert conn.execute("SELECT transcript FROM entries WHERE id=?", (e["id"],)).fetchone() == (e["transcript"],)
    finally:
        if not original.exists():
            moved.rename(original)
    assert client.get("/health").status_code == 200
    assert _read(client, device_a).json()["entries"][0]["id"] == e["id"]


def test_absent_volume_at_startup_never_provisions(tmp_path, monkeypatch, device_a):
    absent = tmp_path / "missing mount" / "diary.db"
    monkeypatch.setenv("AAJ_DB_PATH", str(absent))
    with TestClient(m.app) as c:
        assert c.get("/health").status_code == 503
        assert _read(c, device_a).status_code == 503
        assert _save(c, device_a).status_code == 503
    assert not absent.parent.exists()


def _patch(c, headers, entry_id, revision, **fields):
    return c.patch(f"/api/entries/{entry_id}", headers=headers,
                   json={"expected_revision": revision, **fields})


def test_stale_entry_edit_is_rejected_and_newer_text_kept(client, device_a):
    entry = make_entry(client, device_a, "Original text.")
    rev = entry.get("revision", 0)
    new = _patch(client, device_a, entry["id"], rev, transcript="Newer edit.")
    assert new.status_code == 200
    stale = _patch(client, device_a, entry["id"], rev, transcript="Earlier draft.")
    assert stale.status_code == 409
    current = stale.json()["detail"]["current"]
    assert current["revision"] == rev + 1 and current["transcript"] == "Newer edit."
    assert _read(client, device_a).json()["entries"][0]["transcript"] == "Newer edit."


def test_concurrent_analysis_cannot_overwrite_newer_commit(client, device_a, monkeypatch):
    e = make_entry(client, device_a, "Original version.")
    revision = e.get("revision", 0)
    started = threading.Event()
    release = threading.Event()
    real = m.analyse
    async def delayed(tx, live):
        if tx == "Slow earlier edit.":
            started.set()
            assert await asyncio.to_thread(release.wait, 8), "never released provider"
        return await real(tx, live)
    monkeypatch.setattr(m, "analyse", delayed)
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        slow = pool.submit(_patch, client, device_a, e["id"], revision, transcript="Slow earlier edit.")
        try:
            assert started.wait(4), "never reached analysis"
            newer = _patch(client, device_a, e["id"], revision, transcript="Later fast edit.")
            assert newer.status_code == 200
        finally:
            release.set()
        assert slow.result(timeout=10).status_code == 409
    assert _read(client, device_a).json()["entries"][0]["transcript"] == "Later fast edit."


def test_wrong_database_refused_in_service_and_at_restart(client, device_a):
    import pytest
    original = _path()
    moved = original.with_name("preserved.db")
    replacement = original.with_name("other-diary.db")
    old_entry = make_entry(client, device_a, "Original preserved diary.")
    identity = m.storage.identity_path(original).read_text()
    m.storage.provision_new(replacement, m._ensure_schema, m._restrict_sqlite_permissions)
    original.rename(moved)
    replacement.rename(original)
    try:
        assert client.get("/health").status_code == 503
        assert _read(client, device_a).status_code == 503
        assert _save(client, device_a).status_code == 503
        # A new worker's startup rejects this file before migration.
        with pytest.raises(sqlite3.Error):
            m._prepare_database()
        assert m.storage.identity_path(original).read_text() == identity
        with closing(sqlite3.connect(original)) as conn:
            assert conn.execute("SELECT COUNT(*) FROM entries").fetchone()[0] == 0
    finally:
        original.rename(replacement)
        moved.rename(original)
        m._prepare_database()
    assert _read(client, device_a).json()["entries"][0]["id"] == old_entry["id"]


def test_wrong_self_consistent_mount_refused_by_external_pin(tmp_path, monkeypatch, device_a):
    import pytest
    intended, wrong = tmp_path / "intended.db", tmp_path / "wrong.db"
    expected = m.storage.provision_new(intended, m._ensure_schema, m._restrict_sqlite_permissions)
    other_id = m.storage.provision_new(wrong, m._ensure_schema, m._restrict_sqlite_permissions)
    assert expected != other_id
    monkeypatch.setenv("AAJ_DB_PATH", str(wrong))
    monkeypatch.setenv("AAJ_DB_EXPECTED_ID", expected)
    with TestClient(m.app) as c:
        assert c.get("/health").status_code == 503
        assert _read(c, device_a).status_code == 503
        assert _save(c, device_a).status_code == 503
    # Re-provisioning cannot overwrite either diary or its companion.
    with pytest.raises(sqlite3.Error):
        m.storage.provision_new(wrong, m._ensure_schema, m._restrict_sqlite_permissions)
    assert m.storage.identity_path(wrong).read_text().strip() == other_id


def test_missing_companion_requires_explicit_restore(tmp_path, monkeypatch, device_a):
    import pytest
    db = tmp_path / "restored.db"
    identity = m.storage.provision_new(db, m._ensure_schema, m._restrict_sqlite_permissions)
    monkeypatch.setenv("AAJ_DB_PATH", str(db))
    with TestClient(m.app) as first:
        before = make_entry(first, device_a, "Verified backup memory.")
    m.storage.identity_path(db).unlink()
    with TestClient(m.app) as c:
        assert c.get("/health").status_code == 503
        assert _read(c, device_a).status_code == 503
        assert not m.storage.identity_path(db).exists()
    assert m.storage.prepare_existing(db, m._ensure_schema, m._restrict_sqlite_permissions, adopt=True) == identity
    with TestClient(m.app) as restored:
        assert restored.get("/health").status_code == 200
        assert _read(restored, device_a).json()["entries"][0]["id"] == before["id"]


def test_edit_revision_precondition_scope_and_no_provider_on_stale(client, device_a, device_b, monkeypatch):
    e = make_entry(client, device_a, "Original private transcript.")
    assert e["revision"] == 0
    assert client.patch(f"/api/entries/{e['id']}", headers=device_a,
                        json={"title": "Missing version"}).status_code == 428
    assert _patch(client, device_b, e["id"], 0, title="Other diary").status_code == 404
    first = _patch(client, device_a, e["id"], 0, title="New title")
    assert first.status_code == 200 and first.json()["entry"]["revision"] == 1
    async def unexpected(*args, **kwargs):
        raise AssertionError("Stale edit must not send content for processing")
    monkeypatch.setattr(m, "analyse", unexpected)
    stale = _patch(client, device_a, e["id"], 0, transcript="Old draft")
    assert stale.status_code == 409 and stale.json()["detail"]["current"]["title"] == "New title"
    assert _patch(client, device_a, e["id"], 1).json()["entry"]["revision"] == 1


def test_people_merge_advances_revision(client, device_a):
    e = make_entry(client, device_a, "I met Rohan for tea.")
    # Populate exact grounded tag fixture; don't depend on heuristic name detection.
    with closing(m._db()) as conn:
        conn.execute('UPDATE entries SET people=? WHERE id=?',
                     ('[{"name":"Rohan","quote":"met Rohan"}]', e["id"]))
        conn.commit()
    merged = client.post("/api/people/merge", headers=device_a, json={"from":"Rohan", "to":"Roh"})
    assert merged.status_code == 200 and merged.json()["updated_entries"] == 1
    stale = _patch(client, device_a, e["id"], e["revision"], title="Old title")
    assert stale.status_code == 409
    assert stale.json()["detail"]["current"]["people"][0]["name"] == "Roh"
