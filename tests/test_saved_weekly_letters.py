"""The weekly letter is a diary record, even if its disposable audio cache is empty."""
import concurrent.futures
import hashlib
import json
import os
import subprocess
import sys
import threading
from contextlib import closing
from datetime import date
from pathlib import Path

from tests.conftest import make_entry
from server import app as m


def entry(c, d, text, day=None):
    return make_entry(c, d, text, explicit_date=(day or m.diary_today()).isoformat())


def generate(c, h, **kw):
    return c.post("/api/letter", headers=h, json={"force": True, **kw})


def archive(c, h, **params):
    r = c.get("/api/letters", headers=h, params=params)
    assert r.status_code == 200, r.text
    return r.json()


def test_text_commits_before_failed_audio_and_survives_new_process(client, device_a, device_b, monkeypatch):
    entry(client, device_a, "I put a little bird feeder by the window.")
    entry(client, device_a, "A quiet day watching the birds.")
    monkeypatch.setattr(m, "live_enabled", lambda: True)
    monkeypatch.setattr(m, "count_if_live", lambda req: True)
    calls = []
    async def chat(*a, **k):
        calls.append("write"); return {"letter": "The invented birds had a good week."}
    async def tts(*a, **k):
        # Text is already committed when TTS starts, not when it succeeds.
        with closing(m._db()) as conn:
            assert conn.execute("SELECT COUNT(*) FROM weekly_letters").fetchone()[0] == 1
        calls.append("tts"); raise TimeoutError()
    monkeypatch.setattr(m.sarvam_client, "chat_json", chat)
    monkeypatch.setattr(m.sarvam_client, "speak_bulbul", tts)
    made=generate(client, device_a, lang="en-IN").json()
    assert made["saved"] and made["letter"] and not made["degraded"] and not made["audio_chunks_b64"]
    assert archive(client, device_a)["current"]["letter"]==made["letter"]
    assert archive(client, device_b)["letters"]==[]
    assert archive(client, device_a, lang="gu-IN")["current"] is None
    assert client.get("/api/letters").status_code==400
    # New interpreter and DB connection, same on-disk database, no provider key or writer.
    code="""from fastapi.testclient import TestClient
from server.app import app
import sys,json
from tests.conftest import install_mock_http
import pytest
install_mock_http(pytest.MonkeyPatch())
with TestClient(app) as client:
    r=client.get('/api/letters',headers={'X-Device-Id':sys.argv[1]})
    print(json.dumps(r.json()['current']['letter']))"""
    proc=subprocess.run([sys.executable,"-c",code,device_a["X-Device-Id"]],check=True,
                        capture_output=True,text=True,cwd=Path(m.ROOT_DIR))
    assert json.loads(proc.stdout)==made["letter"]
    assert calls==["write","tts"]
    again=generate(client,device_a,lang="en-IN").json()
    assert again["letter"]==made["letter"] and calls==["write","tts","tts"]
    assert len(archive(client,device_a)["letters"])==1


def test_history_languages_export_and_source_redaction(client, device_a, device_b, monkeypatch):
    day=[date(2026,12,27)]  # Sunday -> new Monday, then new year
    monkeypatch.setattr(m,"diary_today",lambda:day[0])
    first=entry(client,device_a,"A private fictional red bicycle.",day[0])
    en=generate(client,device_a,lang="en").json()
    gu=generate(client,device_a,lang="gu").json()
    assert en["saved"] and gu["saved"] and en["week_start"]=="2026-12-21"
    assert len(archive(client,device_a)["letters"])==2
    assert archive(client,device_a,lang="gu")["current"]["letter"]==gu["letter"]
    day[0]=date(2026,12,28)
    assert archive(client,device_a)["current"] is None
    recent=entry(client,device_a,"A fresh notebook for next week.",day[0])
    new=generate(client,device_a).json()
    assert new["week_start"]=="2026-12-28" and new["week_end"]=="2027-01-03"
    assert len(archive(client,device_a)["letters"])==3
    assert len(client.get("/api/export",headers=device_a).json()["weekly_letters"])==3
    assert gu["letter"] in client.get("/api/export?format=md",headers=device_a).text
    assert client.get("/api/export",headers=device_b).json()["weekly_letters"]==[]
    assert "audio" not in str(archive(client,device_a)["letters"])
    # Clearing samples must not delete personal snapshots; editing a source must
    # invalidate only its week and all its language variants.
    assert client.post("/api/sample/clear",headers=device_a).status_code==200
    assert len(archive(client,device_a)["letters"])==3
    assert client.patch("/api/entries/"+str(first["id"]),headers=device_a,json={"title":"Privacy edit","expected_revision":first["revision"]}).status_code==200
    assert [r["week_start"] for r in archive(client,device_a)["letters"]]==["2026-12-28"]
    assert client.delete("/api/entries/"+str(recent["id"]),headers=device_a).status_code==200
    assert archive(client,device_a)["letters"]==[]


def test_empty_and_sample_never_enter_personal_archive(client, device_a):
    assert generate(client,device_a).json()["not_enough"]
    sample=generate(client,device_a,include_sample=1).json()
    assert sample["sample_only"] and sample["letter"] and not sample["saved"]
    assert archive(client,device_a)["letters"]==[]
    assert client.get("/api/export?include_sample=1",headers=device_a).json()["weekly_letters"]==[]


def test_late_write_after_equal_length_edit_is_rejected(client,device_a,monkeypatch):
    old="I bought a red notebook."
    e=entry(client,device_a,old)
    monkeypatch.setattr(m,"live_enabled",lambda:True)
    monkeypatch.setattr(m,"count_if_live",lambda req:True)
    async def chat(*a,**k):
        with closing(m._db()) as conn:
            conn.execute("UPDATE entries SET transcript=? WHERE id=?",(old.replace("red","new"),e["id"]))
            conn.commit()
        return {"letter":"do not show the old content"}
    monkeypatch.setattr(m.sarvam_client,"chat_json",chat)
    r=generate(client,device_a)
    assert r.status_code==409 and "old content" not in r.text
    assert archive(client,device_a)["letters"]==[]


def test_concurrent_generation_commits_one_identical_snapshot(client,device_a,monkeypatch):
    entry(client,device_a,"An invented lunch with friends.")
    monkeypatch.setattr(m,"live_enabled",lambda:True)
    monkeypatch.setattr(m,"count_if_live",lambda req:True)
    barrier=threading.Barrier(2); counter=iter(["First candidate","Second candidate"])
    async def chat(*a,**k):
        import asyncio
        text=next(counter);await asyncio.to_thread(barrier.wait,5)
        return {"letter":text}
    async def silent(*a,**k):return []
    monkeypatch.setattr(m.sarvam_client,"chat_json",chat)
    monkeypatch.setattr(m.sarvam_client,"speak_bulbul",silent)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        result=list(pool.map(lambda _:generate(client,device_a).json(),range(2)))
    sure=archive(client,device_a)
    assert len(sure["letters"])==1
    assert result[0]["letter"]==result[1]["letter"]==sure["current"]["letter"]


def test_safe_legacy_recovery_requires_exact_owner_week_language_and_own_sources(client,device_a,device_b):
    row=entry(client,device_a,"A valid legacy letter source.")
    start,end=(d.isoformat() for d in m.week_bounds(m.diary_today()))
    sig=hashlib.sha256(f"{row['id']}:{row['created_at']}:{len(row['transcript'])}".encode()).hexdigest()[:16]
    def key(owner,lang):return f"{owner}:{start}:1:{lang}:priya:off:{sig}"
    body={"letter":"Earlier recoverable text","not_enough":False,"sample_only":False,
          "week_start":start,"week_end":end,"lang":"en-IN","voice":"priya","entry_count":1}
    owner=device_a["X-Device-Id"]
    with closing(m._db()) as conn:
        conn.execute("DROP TABLE weekly_letters")
        conn.execute("DELETE FROM meta WHERE key='weekly_letters_migration_v1'")
        for k,b in [(key(owner,"en-IN"),body),(key(owner,"gu-IN"),dict(body,sample_only=True,lang="gu-IN")),
                    (key(device_b["X-Device-Id"],"en-IN"),body)]:
            conn.execute("INSERT INTO letter_cache VALUES(?,?,?)",(k,json.dumps(b),m.ist_now().isoformat()))
        conn.commit()
    m._prepare_database()
    assert archive(client,device_a)["current"]["letter"]=="Earlier recoverable text"
    assert len(archive(client,device_a)["letters"])==1
    assert archive(client,device_b)["letters"]==[]
    client.delete("/api/entries",headers=device_a)
    assert archive(client,device_a)["letters"]==[]
