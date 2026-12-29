"""Synthetic, owner-scoped idempotency/deletion races; no live provider use."""
import asyncio
from concurrent.futures import ThreadPoolExecutor
from threading import Event

from tests.conftest import make_entry
from server import app as app_mod


def entries(client, owner):
    return client.get("/api/entries?include_sample=0", headers=owner).json()["entries"]


def cancel(client, owner, key):
    return client.delete("/api/entries/by-client", params={"client_id":key}, headers=owner)


def post(client, owner, key, generation=0):
    return client.post("/api/entries/text", headers=owner,
                       json={"transcript":"Synthetic note to forget", "client_id":key,
                             "delete_generation":generation})


def test_cancel_before_create_and_after_ambiguous_response(client, device_a, device_b):
    key="synthetic-shared-key"
    kept=make_entry(client,device_b,"Other diary stays",client_id=key)
    assert cancel(client,device_a,key).json()=={"ok":True}
    assert post(client,device_a,key).status_code==410
    assert entries(client,device_a)==[]
    assert entries(client,device_b)==[kept]
    assert cancel(client,device_a,key).status_code==200
    # The create did commit; discard its response, as after a transport failure.
    assert post(client,device_a,"lost-ack").is_success
    assert cancel(client,device_a,"lost-ack").is_success
    assert cancel(client,device_a,"lost-ack").is_success  # lost delete ack too
    assert post(client,device_a,"lost-ack").status_code==410
    assert entries(client,device_a)==[]
    doc=client.get("/api/export?format=json",headers=device_a).json()
    assert doc["entries"]==[]
    assert "Synthetic note to forget" not in str(doc)
    assert cancel(client,{"X-Device-Id":"sample"},key).status_code==403


def test_delete_while_create_has_entered_analysis(client,device_a,monkeypatch):
    started,release=Event(),Event()
    original=app_mod.analyse

    async def held(transcript,live):
        started.set()
        assert await asyncio.to_thread(release.wait,8)
        return await original(transcript,live)

    monkeypatch.setattr(app_mod,"analyse",held)
    with ThreadPoolExecutor(max_workers=1) as pool:
        future=pool.submit(post,client,device_a,"analysis-in-flight")
        try:
            assert started.wait(8)
            result=cancel(client,device_a,"analysis-in-flight")
            assert result.status_code==200
        finally:
            release.set()
        assert future.result(timeout=8).status_code==410
    assert entries(client,device_a)==[]


def test_numeric_delete_and_full_wipe_also_refuse_replay(client,device_a,device_b):
    own=make_entry(client,device_a,"Delete via numeric ID",client_id="numeric-key")
    url="/api/entries/"+str(own["id"])
    assert client.delete(url,headers=device_b).status_code==404
    assert client.delete(url,headers=device_a).status_code==200
    assert post(client,device_a,"numeric-key").status_code==410
    make_entry(client,device_a,"Full wipe removes this",client_id="wipe-key")
    generation=client.delete("/api/entries",headers=device_a).json()["generation"]
    assert post(client,device_a,"wipe-key",generation).status_code==410
    assert entries(client,device_a)==[]


def test_tombstone_survives_database_reopen(client,device_a):
    assert cancel(client,device_a,"durable-delete").is_success
    # Every API request opens SQLite anew; verify persisted minimal metadata as well.
    from contextlib import closing
    with closing(app_mod._db()) as db:
        row=db.execute("SELECT * FROM deleted_client_ids WHERE device_id=?",
                       (device_a["X-Device-Id"],)).fetchone()
        assert set(row.keys())=={"device_id","client_hash"}
        assert len(row["client_hash"])==64 and row["client_hash"]!="durable-delete"
    assert post(client,device_a,"durable-delete").status_code==410


def test_client_id_deletion_redacts_own_letter_and_embedding(client,device_a,device_b):
    from contextlib import closing
    a=make_entry(client,device_a,"Private red notebook",client_id="redaction-key")
    b=make_entry(client,device_b,"Private blue notebook",client_id="redaction-key")
    for owner in (device_a,device_b):
        result=client.post("/api/letter",headers=owner,json={"force":True})
        assert result.json()["saved"]
    with closing(app_mod._db()) as db:
        for owner,row in ((device_a,a),(device_b,b)):
            db.execute("INSERT INTO entry_embeddings(entry_id,device_id,content_hash,vector) VALUES(?,?,?,?)",
                       (row["id"],owner["X-Device-Id"],"fixture-hash","[0.1]"))
        db.commit()
    assert cancel(client,device_a,"redaction-key").is_success
    assert client.get("/api/letters",headers=device_a).json()["letters"]==[]
    assert len(client.get("/api/letters",headers=device_b).json()["letters"])==1
    with closing(app_mod._db()) as db:
        ids=[r[0] for r in db.execute("SELECT entry_id FROM entry_embeddings")]
        assert ids==[b["id"]]
