"""Ask factual recall cannot inherit provider prose; server and local calendar rules agree."""
import json
import subprocess
from datetime import datetime
from pathlib import Path

import pytest

from server import app as diary
from tests.conftest import make_entry

ROOT=Path(__file__).resolve().parents[1]
FIXTURE=ROOT/"tests/ask_date_fixtures.json"
CASES=json.loads(FIXTURE.read_text())


@pytest.mark.parametrize("case", CASES["cases"], ids=[f"{i}-{c['query']}" for i,c in enumerate(CASES["cases"])])
def test_server_ask_calendar_scope(case):
    today=diary.diary_today(datetime.fromisoformat(case["now"]).astimezone(diary.IST))
    assert today.isoformat()==case["diary_day"]
    scope=diary._ask_query_scope(case["query"],today)
    assert list(scope[:2])==case["range"]
    assert scope[2]==case["latest"]
    assert scope[-1]==case.get("invalid",False)
    entries=[dict(e,created_at=e["date"]+"T08:00:00Z",title="fixture",people=[],themes=[]) for e in CASES["entries"]]
    refs=diary._keyword_ask_evidence(case["query"],entries,scope)
    assert [r["id"] for r in refs]==case["ids"]
    assert all(r["quote"] in next(e["transcript"] for e in entries if e["id"]==r["id"]) for r in refs)


def test_local_ask_calendar_uses_same_fixtures(tmp_path):
    esbuild=ROOT/"frontend/node_modules/.bin/esbuild"
    assert esbuild.exists(), "npm ci in frontend first"
    bundle=tmp_path/"ask_calendar.mjs"
    subprocess.run([str(esbuild),"tests/ask_date_consistency.mjs","--bundle","--platform=node","--format=esm",f"--outfile={bundle}"],cwd=ROOT,check=True,timeout=30)
    subprocess.run(["node",str(bundle),str(FIXTURE)],cwd=ROOT,check=True,timeout=30)


def test_exact_quote_cannot_authorize_invented_provider_answer(client,device_a,device_b,monkeypatch):
    entry=make_entry(client,device_a,"Rohan brought a pencil.")
    make_entry(client,device_b,"Rohan bought a car.")
    monkeypatch.setenv("SARVAM_API_KEY","test-placeholder")
    async def contradictory(system,user,max_tokens=900):
        if system==diary._ASK_FILTER_SYSTEM:
            return {"person":"Rohan"}
        assert system==diary._ASK_ANSWER_SYSTEM
        assert entry["transcript"] in user and "Rohan bought a car." not in user
        return {"found":True,"answer":"Rohan bought a car.",
                "evidence":[{"id":entry["id"],"quote":entry["transcript"]}]}
    monkeypatch.setattr(diary.sarvam_client,"chat_json",contradictory)
    result=client.post("/api/ask",headers=device_a,json={"question":"What did Rohan bring?"}).json()
    assert not result["no_match"] and not result["degraded"]
    assert result["answer"]==f"{entry['date']}: “{entry['transcript']}”"
    assert "car" not in result["answer"]
    assert [r["id"] for r in result["citations"]]==[entry["id"]]


def test_explicit_previous_week_cannot_be_narrowed_by_model(client,device_a,monkeypatch):
    monkeypatch.setattr(diary,"diary_today",lambda *a:datetime(2026,12,29).date())
    older=make_entry(client,device_a,"Rohan brought a pencil.",explicit_date="2026-12-21")
    newer=make_entry(client,device_a,"Rohan brought chai.",explicit_date="2026-12-24")
    make_entry(client,device_a,"Rohan today.",explicit_date="2026-12-29")
    monkeypatch.setenv("SARVAM_API_KEY","test-placeholder")
    async def incorrect_range(system,user,max_tokens=900):
        if system==diary._ASK_FILTER_SYSTEM:
            return {"person":"Rohan","date_from":"2026-12-29","date_to":"2026-12-29","mode":"latest"}
        assert older["transcript"] in user and newer["transcript"] in user and "Rohan today." not in user
        return {"found":True,"evidence":[{"id":e["id"],"quote":e["transcript"]} for e in (older,newer)]}
    monkeypatch.setattr(diary.sarvam_client,"chat_json",incorrect_range)
    result=client.post("/api/ask",headers=device_a,json={"question":"Rohan last week"}).json()
    assert result["filter"]["mode"]=="all"
    assert (result["filter"]["date_from"],result["filter"]["date_to"])==("2026-12-21","2026-12-27")
    assert [r["id"] for r in result["citations"]]==[newer["id"],older["id"]]
    # Date-only retrieval uses the local deterministic path even with a configured provider.
    result=client.post("/api/ask",headers=device_a,json={"question":"What happened last week?"}).json()
    assert result["degraded"]
    assert [r["id"] for r in result["citations"]]==[newer["id"],older["id"]]


def test_offline_api_previous_week_includes_both_monday_and_weekend_but_not_today(client,device_a,monkeypatch):
    monkeypatch.setattr(diary,"diary_today",lambda *a:datetime(2026,12,29).date())
    monday=make_entry(client,device_a,"Rohan brought a pencil.",explicit_date="2026-12-21")
    sunday=make_entry(client,device_a,"Rohan brought chai.",explicit_date="2026-12-27")
    make_entry(client,device_a,"Rohan called today.",explicit_date="2026-12-29")
    for question in ("Rohan last week","What happened last week?"):
        result=client.post("/api/ask",headers=device_a,json={"question":question}).json()
        assert result["degraded"] and not result["no_match"]
        assert [r["id"] for r in result["citations"]]==[sunday["id"],monday["id"]]
