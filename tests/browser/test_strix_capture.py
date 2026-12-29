"""Local, synthetic regressions for capture ownership and preserving reviewed text/audio."""
import base64
import re
import pytest


def rows(client, owner):
    return client.get("/api/entries?include_sample=0", headers={"X-Device-Id": owner}).json()["entries"]


def queued(page, owner):
    return page.evaluate("""owner => new Promise(resolve=>{
      const req=indexedDB.open('aaj-pending',2);req.onupgradeneeded=()=>req.result.createObjectStore('audio',{keyPath:'id'}).createIndex('owner','owner');
      req.onsuccess=()=>{const db=req.result;const r=db.transaction('audio').objectStore('audio').index('owner').getAll(owner);r.onsuccess=()=>{const result=r.result.map(x=>({id:x.id,owner:x.owner,entryDate:x.entryDate,size:x.blob.size,generation:x.generation}));db.close();resolve(result)}};
    })""",owner)


def enable_speech(monkeypatch, text):
    from server import sarvam_client
    monkeypatch.setenv("SARVAM_API_KEY","synthetic-test")
    monkeypatch.setenv("AAJ_PRISM_ENABLED","0")
    calls=[]
    async def stt(blob,**kwargs):
        calls.append(len(blob))
        return {"transcript":text, "language":"en-IN"}
    async def fallback(*args,**kwargs): return None
    monkeypatch.setattr(sarvam_client,"transcribe_saaras",stt)
    monkeypatch.setattr(sarvam_client,"chat_json",fallback)
    return calls


def record(page,expect):
    page.goto("https://aaj.test/#/today")
    page.locator("#micBtn").click()
    page.get_by_role("button",name="Got it, let's start").click()
    expect(page.locator("#micBtn")).to_have_attribute("aria-pressed","true")
    page.wait_for_timeout(1000)


@pytest.mark.parametrize("action",["switch","wipe"])
def test_delayed_recorder_finishes_only_in_its_original_diary(app_page,client,device_b,monkeypatch,action):
    page,expect=app_page; calls=enable_speech(monkeypatch,"My original diary recording.")
    page.add_init_script("""(() => {
      const d=Object.getOwnPropertyDescriptor(MediaRecorder.prototype,'onstop');
      Object.defineProperty(MediaRecorder.prototype,'onstop',{configurable:true,get:d.get,set(fn){
        d.set.call(this,function(event){window.releaseStop=()=>fn.call(this,event);});
      }});
    })()""")
    requests=[]
    page.on("request",lambda req: requests.append(req.headers.get("x-device-id")) if req.url.endswith("/api/entries/audio") else None)
    record(page,expect)
    owner=page.evaluate("JSON.parse(localStorage.aaj_device_id)"); dest=device_b["X-Device-Id"]
    # Both instrumentation and the native stop event must actually execute.
    assert page.evaluate("() => Object.getOwnPropertyDescriptor(MediaRecorder.prototype,'onstop').set.toString().includes('releaseStop')")
    # Deterministically hold the production watchdog while Settings lazy-loads on slow CI.
    # The raw native stop event is also held by the wrapper above.
    page.evaluate("""() => {const real=window.setTimeout;window.setTimeout=(fn,ms,...args)=>
      real(fn,ms===1600?20_000:ms,...args);}""")
    page.evaluate("location.hash='/settings'")
    if action=="switch":
        page.get_by_role("textbox",name="Paste a recovery code").fill(dest)
        page.get_by_role("button",name="Restore",exact=True).click()
        assert page.evaluate("JSON.parse(localStorage.aaj_device_id)")==dest
    else:
        page.get_by_role("button",name="Delete all my entries",exact=True).click()
        page.get_by_role("button",name="Really? Tap again to delete",exact=True).click()
        expect(page.get_by_text("All your entries are deleted.",exact=True)).to_be_visible()
    # Release the native event only after the other diary was restored/cleared.
    for _ in range(100):
        if page.evaluate("() => typeof window.releaseStop === 'function'"): break
        page.wait_for_timeout(30)
    assert page.evaluate("() => typeof window.releaseStop === 'function'")
    assert not requests
    page.evaluate("() => window.releaseStop()")
    page.wait_for_timeout(650)
    assert not requests and not calls and not rows(client,dest) and not queued(page,dest)
    assert not rows(client,owner)
    items=queued(page,owner)
    if action=="switch":
        assert len(items)==1 and items[0]["owner"]==owner and items[0]["size"]>1024
        page.get_by_role("textbox",name="Paste a recovery code").fill(owner)
        page.get_by_role("button",name="Restore",exact=True).click()
        expect(page.get_by_role("button",name="Retry sending recording",exact=True)).to_be_visible()
        page.get_by_role("button",name="Retry sending recording",exact=True).click()
        expect(page.get_by_role("button",name="Retry sending recording",exact=True)).to_have_count(0)
        assert requests==[owner] and len(rows(client,owner))==1 and not queued(page,owner)
    else:
        assert not items


def test_long_voice_transcript_preserves_every_character(app_page,client,monkeypatch):
    page,expect=app_page
    text=("Local words a b c. "*220)[:4003]+" tail intact"
    assert len(text)==4015
    calls=enable_speech(monkeypatch,text)
    record(page,expect); owner=page.evaluate("JSON.parse(localStorage.aaj_device_id)")
    page.locator("#micBtn").click()
    for _ in range(120):
        if rows(client,owner): break
        page.wait_for_timeout(50)
    assert rows(client,owner)[0]["transcript"]==text
    expect(page.get_by_role("button",name="Retry sending recording",exact=True)).to_have_count(0)
    assert not queued(page,owner)
    # A full exact transcript stays editable and saves without loss.
    page.locator("article .entry-card-main").filter(has_text="Local words").first.click()
    dialog=page.get_by_role("dialog")
    dialog.get_by_role("button",name="Edit",exact=True).click()
    editor=dialog.get_by_role("textbox",name="Entry text")
    expect(editor).to_have_value(text)
    editor.fill(text+"!")
    dialog.get_by_role("button",name="Save",exact=True).click()
    for _ in range(120):
        if rows(client,owner)[0]["transcript"]==text+"!": break
        page.wait_for_timeout(50)
    assert rows(client,owner)[0]["transcript"]==text+"!"


def test_photo_replacement_failure_and_cancel_preserve_original_token(app_page,client,monkeypatch):
    from server import sarvam_client
    page,expect=app_page
    monkeypatch.setenv("SARVAM_API_KEY","synthetic-test")
    monkeypatch.setenv("AAJ_DOCAI_ENABLED","1")
    attempts=[]
    async def ocr(*args,**kwargs):
        attempts.append(1)
        if len(attempts)==2: return {"error":"failed"}
        return {"text":"Original OCR" if len(attempts)==1 else "Replacement OCR","language":"en-IN"}
    monkeypatch.setattr(sarvam_client,"docai_parse",ocr)
    page.goto("https://aaj.test/#/today"); page.locator(".capture-alternate-toggle").click()
    page.get_by_role("button",name=re.compile("Photograph a handwritten")).click()
    data=base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+iqQsAAAAASUVORK5CYII=")
    inp=page.locator("input[accept='image/jpeg,image/png']")
    def pick(n): inp.set_input_files({"name":f"fixture{n}.png","mimeType":"image/png","buffer":data})
    pick(1);page.get_by_role("button",name="Got it, let's start").click()
    box=page.get_by_role("textbox",name=re.compile("What we read"))
    expect(box).to_have_value("Original OCR"); box.fill("My carefully corrected words.")
    pick(2)
    expect(page.get_by_text(re.compile("couldn't read handwriting"))).to_be_visible()
    expect(box).to_have_value("My carefully corrected words.")
    prompts=[]
    def decline(d):
        prompts.append(d.message); d.dismiss()
    page.on("dialog",decline)
    pick(3)
    for _ in range(100):
        if prompts: break
        page.wait_for_timeout(30)
    page.remove_listener("dialog",decline)
    assert len(prompts)==1
    expect(box).to_have_value("My carefully corrected words.")
    page.get_by_role("button",name="Save this entry",exact=True).click()
    owner=page.evaluate("JSON.parse(localStorage.aaj_device_id)")
    expect(page.get_by_text("My carefully corrected words.",exact=False).first).to_be_visible()
    assert [r["transcript"] for r in rows(client,owner)]==["My carefully corrected words."]


def test_oversize_audio_remains_downloadable_without_repeated_retry(app_page,client,monkeypatch):
    page,expect=app_page
    calls=enable_speech(monkeypatch,"x"*12001)
    record(page,expect); owner=page.evaluate("JSON.parse(localStorage.aaj_device_id)")
    page.locator("#micBtn").click()
    button=page.get_by_role("button",name="Download recording 1",exact=True)
    expect(button).to_be_visible()
    expect(page.get_by_text(re.compile("Transcript exceeds 12,000 characters"))).to_be_visible()
    assert not rows(client,owner) and len(calls)==1
    item=queued(page,owner)[0]
    assert item["owner"]==owner and item["size"]>1024
    expect(page.get_by_role("button",name="Retry sending recording",exact=True)).to_have_count(0)
    page.reload()
    expect(button).to_be_visible()
    expect(page.get_by_role("button",name="Retry sending recording",exact=True)).to_have_count(0)
    with page.expect_download() as result:
        button.click()
    download=result.value
    assert download.path().stat().st_size==item["size"]
    assert len(calls)==1 and queued(page,owner)[0]["id"]==item["id"]


def test_voice_diary_day_is_fixed_at_microphone_start(app_page,client,monkeypatch):
    page,expect=app_page
    enable_speech(monkeypatch,"A memory before the diary day rolled over.")
    record(page,expect)
    owner=page.evaluate("JSON.parse(localStorage.aaj_device_id)")
    expected=page.evaluate("new Date(Date.now()+5_400_000).toISOString().slice(0,10)")
    # Move the wall-clock date for diaryDate() only, not the elapsed recording timer.
    page.evaluate("""() => {const Actual=window.Date;window.Date=class extends Actual {
      constructor(...args){super(...(args.length?args:[Actual.now()+86_400_000]));}
    }}""")
    page.locator("#micBtn").click()
    for _ in range(120):
        if rows(client,owner): break
        page.wait_for_timeout(50)
    assert rows(client,owner)[0]["diary_date"]==expected
