import assert from "node:assert/strict";
import {CaptureDraft, guardDraftUnload} from "../frontend/src/utils/captureDraft.ts";
import {startServiceWorker} from "../frontend/src/utils/pwa.ts";

// Consent belongs to the exact displayed text. An old submit must not clear replacement content.
const mine = new CaptureDraft(), theirs = new CaptureDraft();
assert.equal(mine.hasWork(), false);
const old = mine.read();
mine.edit({text:"स्मृति", devaLang:"mr-IN", cleanCopy:"A clean copy", fromDictate:true, note:"voice"});
assert.equal(mine.begin(old), null);
assert.equal(theirs.read().text, "");
const text = mine.read(), t = mine.begin(text);
assert.ok(t); assert.ok(mine.read().saving); assert.equal(mine.begin(mine.read()), null);
mine.edit({text:"a keystroke after submission"});
assert.equal(mine.read().text, text.text);
assert.ok(mine.finish(t, false)); assert.equal(mine.read().saving, false);
for (const field of ["text","cleanCopy","fromDictate","devaLang","note"]) assert.equal(mine.read()[field],text[field]);
const oldOwner = mine.begin(mine.read());
mine.reset(); mine.edit({text:"another diary"});
assert.equal(mine.finish(oldOwner, true), false);
assert.equal(mine.finish(oldOwner, false), false);
assert.equal(mine.read().text,"another diary");
assert.ok(mine.finish(mine.begin(mine.read()), true));
assert.equal(mine.hasWork(), false); assert.equal(mine.read().fromDictate,false);

// Service worker updates must not reload on another route when no textareas are visible.
// Avoid Node's non-writable legacy Event.returnValue when simulating a browser.
class Target {
  events = new Map();
  addEventListener(t, f) { const list = this.events.get(t) || new Set(); list.add(f); this.events.set(t,list); }
  removeEventListener(t,f) { this.events.get(t)?.delete(f); }
  fire(t,e={}) { for (const cb of this.events.get(t) || []) cb(e); }
}
const win = new Target(), doc = new Target(), sw = new Target();
let reloads=0;
win.location={reload:()=>reloads++}; doc.visibilityState="visible";
doc.querySelector=()=>null; doc.querySelectorAll=()=>[];
sw.controller={}; sw.register=async()=>({}); sw.getRegistration=async()=>null;
Object.defineProperty(globalThis,"window",{value:win,configurable:true});
Object.defineProperty(globalThis,"document",{value:doc,configurable:true});
Object.defineProperty(globalThis,"navigator",{value:{serviceWorker:sw},configurable:true});
const unguard=guardDraftUnload(mine), unregister=startServiceWorker(mine.hasWork);
assert.equal(win.events.get("beforeunload")?.size || 0,0);
mine.edit({text:"Still composing"});
let warned=false; win.fire("beforeunload",{preventDefault(){warned=true;},returnValue:"old"});
assert.ok(warned);
sw.fire("controllerchange"); win.fire("hashchange"); doc.fire("visibilitychange"); assert.equal(reloads,0);
const saving=mine.begin(mine.read()); mine.finish(saving,true);
assert.equal(win.events.get("beforeunload").size,0);
win.fire("hashchange"); assert.equal(reloads,1); win.fire("hashchange"); assert.equal(reloads,1);
mine.edit({text:"another"}); unguard(); unregister();
assert.equal(win.events.get("beforeunload").size,0);assert.equal(win.events.get("hashchange").size,0);
assert.equal(sw.events.get("controllerchange").size,0);
