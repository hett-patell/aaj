"""Risk checks: stale PWA shell, pre-Phase-1 entries, cap defaults."""
import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def test_sw_update_flow_and_no_api_cache():
    sw = (ROOT / "web/sw.js").read_text()
    app = (ROOT / "web/app.js").read_text()
    assert "skipWaiting" in sw and "clients.claim" in sw
    assert 'startsWith("/api/")' in sw and '"/health"' in sw
    assert "network-first" in sw
    assert "reg.update()" in app and "controllerchange" in app
    assert "state.recording" in app  # never reload mid-recording
    # identity keys preserved across versions
    assert "aaj_device_id" in app and "bol_device_id" in app


def test_global_cap_default_1000(client):
    health = client.get("/health").json()
    assert health["caps"]["global_daily"] == 1000
    assert health["caps"]["per_ip_daily"] == 60


def test_pre_phase1_entries_open_search_export(tmp_path, monkeypatch):
    """Old DB with only original columns must migrate in place."""
    db = tmp_path / "old.db"
    conn = sqlite3.connect(db)
    conn.execute(
        "CREATE TABLE entries (id INTEGER PRIMARY KEY AUTOINCREMENT,"
        " device_id TEXT NOT NULL, date TEXT NOT NULL,"
        " created_at TEXT NOT NULL, transcript TEXT NOT NULL)")
    conn.execute(
        "INSERT INTO entries(device_id,date,created_at,transcript)"
        " VALUES(?,?,?,?)",
        ("device-old-1111-2222-3333-4444555", "2026-12-20", "2026-12-20T21:00:00+05:30",
         "Mummy sathe vaat thai, bahu saras divas hato."))
    conn.commit(); conn.close()
    monkeypatch.setenv("AAJ_DB_PATH", str(db))
    monkeypatch.setenv("AAJ_SEED_PATH", str(tmp_path / "no-seed.json"))
    from fastapi.testclient import TestClient
    from server import app as app_mod
    with TestClient(app_mod.app) as c:
        h = {"X-Device-Id": "device-old-1111-2222-3333-4444555"}
        entries = c.get("/api/entries?include_sample=0", headers=h).json()
        mine = [e for e in entries["entries"] if "Mummy" in e["transcript"]]
        assert mine and mine[0]["mood_label"] == "mixed"
        assert mine[0]["people"] == [] and mine[0]["is_sample"] is False
        found = c.get("/api/entries?q=Mummy&include_sample=0",
                      headers=h).json()
        assert any("Mummy" in e["transcript"] for e in found["entries"])
        exp = c.get("/api/export?format=json&include_sample=0", headers=h)
        assert exp.status_code == 200
        assert "Mummy sathe" in json.dumps(exp.json())
        md = c.get("/api/export?format=md&include_sample=0", headers=h)
        assert md.status_code == 200 and "Mummy sathe" in md.text
