"""Synthetic Aaj acceptance suite: no outside network, no real credentials or speech."""
import io
import json
import re
import shutil
import subprocess
import wave
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path

import httpx
import pytest

from server import app as diary
from server import sarvam_client as provider
from tests.conftest import make_entry

ROOT=Path(__file__).resolve().parents[1]


def wav_fixture():
    out=io.BytesIO()
    with wave.open(out,"wb") as w:
        w.setnchannels(1);w.setsampwidth(2);w.setframerate(16000)
        w.writeframes((b"\x00\x20"*20+b"\x00\xe0"*20)*400)
    return out.getvalue()


def install_fixture(monkeypatch, fn):
    monkeypatch.setattr(provider,"BASE_URL","https://fixture.invalid")
    def respond(req):
        assert req.url.host=="fixture.invalid"
        return fn(req)
    @asynccontextmanager
    async def local_http():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as mock:
            yield mock
    monkeypatch.setattr(provider,"_http_client",local_http)


def test_synthetic_speech_save_cite_translate_search_letter(client,device_a,device_b,monkeypatch):
    text="આજે Nila સાથે ચા પીધી. We finished the kite sketch."
    quote="Nila સાથે ચા પીધી"
    calls=[]
    monkeypatch.setenv("SARVAM_API_KEY","test-placeholder")
    monkeypatch.setenv("AAJ_PRISM_ENABLED","0")
    wav=wav_fixture()
    if not shutil.which("ffmpeg"):
        async def already_pcm(data,loudnorm=True):
            assert data==wav
            return data
        monkeypatch.setattr(provider,"_to_wav16k",already_pcm)
    def respond(r):
        path=r.url.path; calls.append(path)
        if path=="/speech-to-text":
            assert b"saaras:v4" in r.content and b"RIFF" in r.content
            return httpx.Response(200,json={"transcript":text,"language_code":"gu-IN"})
        body=json.loads(r.content)
        if path=="/v2/chat/completions":
            assert body["model"]=="sarvam-105b"
            sys,user=[msg["content"] for msg in body["messages"]]
            if sys==diary._ANALYSIS_SYSTEM:
                assert text in user
                result={"title":"Tea and kites","summary":"A sketch with Nila","mood_label":"calm","people":[{"name":"Nila","quote":quote}],"themes":[{"name":"drawing","quote":"the kite sketch"}],"win":"We finished the kite sketch."}
            elif sys==diary._ASK_FILTER_SYSTEM:
                result={"person":"Nila","mode":"latest"}
            elif sys==diary._ASK_ANSWER_SYSTEM:
                assert text in user and user.count("Entry ID:")==1
                eid=int(re.search(r"Entry ID: (\d+)",user)[1])
                result={"found":True,"answer":"You had tea with Nila.","evidence":[{"id":eid,"quote":quote}]}
            elif sys==diary._LETTER_SYSTEM:
                assert text in user
                result={"letter":"You had tea with Nila and sketched a kite."}
            else:
                pytest.fail("Unexpected chat operation")
            return httpx.Response(200,json={"choices":[{"message":{"content":json.dumps(result)}}]})
        if path=="/translate":
            assert body["model"]==provider.MAYURA_MODEL and body["input"]==text
            return httpx.Response(200,json={"translated_text":"I had tea with Nila."})
        if path=="/v2/embeddings":
            assert body["model"]==provider.EMBED_MODEL
            return httpx.Response(200,json={"data":[{"index":i,"embedding":[.2,.8]} for i in range(len(body["input"]))]})
        if path=="/text-to-speech":
            assert body["model"]==provider.BULBUL_MODEL
            return httpx.Response(200,json={"audios":["UklGRg=="]})
        pytest.fail("Unexpected fake provider route")
    install_fixture(monkeypatch,respond)
    def create():
        return client.post("/api/entries/audio",headers=device_a,files={"audio":("test.wav",wav,"audio/wav")},data={"client_id":"fixture-mic","duration_ms":"1000","delete_generation":"0"})
    result=create();assert result.status_code==200,result.text
    row=result.json()["entry"];eid=row["id"]
    assert row["source"]=="voice" and row["transcript"]==text and row["language"]=="gu-IN" and row["mood_source"]=="sarvam-105b"
    assert row["people"]==[{"name":"Nila","quote":quote}] and not row["is_sample"]
    before=list(calls);monkeypatch.delenv("SARVAM_API_KEY")
    assert create().json()=={"entry":row,"deduped":True}
    monkeypatch.setenv("DEMO_KILL_SWITCH","1")
    assert create().json()=={"entry":row,"deduped":True} and calls==before
    monkeypatch.delenv("DEMO_KILL_SWITCH");monkeypatch.setenv("SARVAM_API_KEY","test-placeholder")
    answer=client.post("/api/ask",headers=device_a,json={"question":"When did I have tea with Nila?","include_sample":1}).json()
    assert not answer["degraded"] and not answer["sample_only"] and not answer["no_match"]
    assert [(r["id"],r["quote"]) for r in answer["citations"]]==[(eid,quote)]
    assert quote in text
    assert client.get(f"/api/entries/{eid}/translation?to=en-IN",headers=device_b).status_code==404
    translated=client.get(f"/api/entries/{eid}/translation?to=en-IN",headers=device_a).json()
    assert translated["source"]!="fallback" and translated["translation"]=="I had tea with Nila."
    search=client.post("/api/search/semantic",headers=device_a,json={"consent": True, "query":"flying paper"}).json()
    assert search["mode"]=="semantic" and [r["entry"]["id"] for r in search["results"]]==[eid]
    letter=client.post("/api/letter",headers=device_a,json={"include_sample":1,"force":True}).json()
    assert letter["entry_count"]==1 and not letter["sample_only"] and not letter["degraded"] and letter["audio_chunks_b64"]
    assert calls.count("/speech-to-text")==1
    assert client.delete("/api/entries",headers=device_a).status_code==200
    assert create().status_code==409


@pytest.mark.parametrize("status,byok,expected,action",[(401,True,403,"Settings"),(403,False,503,"host"),(429,True,429,"later")])
def test_rejections_guide_recovery_but_never_create_entries(client,device_a,monkeypatch,status,byok,expected,action):
    if not byok: monkeypatch.setenv("SARVAM_API_KEY","host-fixture-only")
    headers={**device_a,**({"X-Sarvam-Api-Key":"fixture-only-key"} if byok else {})}
    wav=wav_fixture();calls=[]
    async def already_pcm(audio,loudnorm=True): return audio if audio==wav else None
    monkeypatch.setattr(provider,"_to_wav16k",already_pcm)
    def deny(r):
        calls.append(r.url.path)
        return httpx.Response(status,text="PRIVATE RAW BODY")
    install_fixture(monkeypatch,deny)
    for path in ("/api/entries/audio","/api/ask/audio"):
        res=client.post(path,headers=headers,files={"audio":("test.wav",wav,"audio/wav")},data={"duration_ms":"1000","delete_generation":"0"})
        assert res.status_code==expected and action in res.json()["detail"]
        assert "PRIVATE RAW BODY" not in res.text and "kept on this device" not in res.text
    assert calls==["/speech-to-text"]*2
    assert client.get("/api/entries?include_sample=0",headers=device_a).json()["entries"]==[]


def test_no_invented_evidence_or_partial_names(client,device_a,monkeypatch):
    one=make_entry(client,device_a,"I met Ann for tea. "+" "*1210+"A hidden red book.")
    two=make_entry(client,device_a,"I met Joanne and walked home.")
    assert diary._person_in("I met બા today.","બા") and not diary._person_in("બાળકો રમે છે.","બા")
    assert [r["id"] for r in diary.apply_ask_filter([one,two],{"person":"Ann","mode":"latest"})]==[one["id"]]
    for eid,quote in ((one["id"],"A hidden red book."),(two["id"],"I met Ann for tea."),(one["id"],"totally invented")):
        assert not diary._verified_ask_evidence({"evidence":[{"id":eid,"quote":quote}]},[one])
    monkeypatch.setenv("SARVAM_API_KEY","test-placeholder")
    async def hallucinate(system,user,max_tokens=900):
        if system==diary._ASK_FILTER_SYSTEM: return {"person":"Ann"}
        return {"found":True,"answer":"Ann won a medal.","evidence":[{"id":one["id"],"quote":"won a medal"}]}
    monkeypatch.setattr(provider,"chat_json",hallucinate)
    for question in ("What did I say?", "Ann medal?", "Cleopatra?"):
        result=client.post("/api/ask",headers=device_a,json={"question":question}).json()
        assert result["no_match"] and not result["citations"] and "won" not in result["answer"]


def test_sample_separate_and_week_bounds(client,device_a,monkeypatch):
    now=date(2026,12,29);monkeypatch.setattr(diary,"diary_today",lambda *a,**kw:now)
    monkeypatch.setenv("SARVAM_API_KEY","test-placeholder")
    def no_call(*a,**kw): pytest.fail("Sample reflection must not use credits or provider")
    monkeypatch.setattr(diary,"count_if_live",no_call)
    for path,payload in (("/api/ask",{"include_sample":1,"question":"Priya?"}),("/api/letter",{"include_sample":1})):
        result=client.post(path,headers=device_a,json=payload).json()
        assert result["sample_only"] and result["degraded"]
    monkeypatch.delenv("SARVAM_API_KEY")
    monkeypatch.setattr(diary, "count_if_live", lambda *args, **kwargs: False)
    make_entry(client,device_a,"A note from last week.",explicit_date="2026-12-27")
    make_entry(client,device_a,"My only current memory.",explicit_date="2026-12-29")
    letter=client.post("/api/letter",headers=device_a,json={"include_sample":1}).json()
    assert not letter["sample_only"] and letter["not_enough"] and letter["entry_count"]==1
    assert (letter["week_start"],letter["week_end"])==("2026-12-28","2027-01-03")
    forced=client.post("/api/letter",headers=device_a,json={"include_sample":1,"force":True}).json()
    assert forced["degraded"] and not forced["not_enough"] and forced["entry_count"]==1


def test_real_frontend_reflection_state_and_mobile_lifecycle(tmp_path):
    esbuild=ROOT/"frontend/node_modules/.bin/esbuild"
    if not esbuild.exists():pytest.skip("Install frontend dependencies first")
    out=tmp_path/"run.mjs"
    subprocess.run([str(esbuild),"tests/recovery_diary_session.mjs","--bundle","--platform=node","--format=esm",f"--outfile={out}"],cwd=ROOT,check=True,timeout=30)
    subprocess.run(["node",str(out)],cwd=ROOT,check=True,timeout=15)
