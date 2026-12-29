import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const appPath = process.argv[2];
const code = readFileSync(appPath, "utf8");

let lastToast = "";
function makeFakeElement(id = "") {
  const classes = new Set();
  const listeners = {};
  const msgChild = { textContent: "" };
  const dummyChild = { addEventListener() {}, textContent: "", style: {} };
  const el = {
    id,
    hidden: false,
    disabled: false,
    value: "",
    textContent: "",
    isConnected: true,
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    _innerHTML: "",
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle: (c, force) => {
        const next = force === undefined ? !classes.has(c) : Boolean(force);
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
    },
    setAttribute() {},
    getAttribute() { return ""; },
    removeAttribute() {},
    pause() {},
    append(..._args) {},
    appendChild(child) {
      if (id === "toastRoot" && child && child._toastMsg) lastToast = child._toastMsg.textContent;
      return child;
    },
    remove() {},
    getContext() { return null; },
    querySelector(sel) {
      if (sel === ".toast-msg") { el._toastMsg = msgChild; return msgChild; }
      return dummyChild;
    },
    querySelectorAll() { return []; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    focus() {},
    scrollIntoView() {},
    select() {},
  };
  return el;
}

const storageMap = new Map();
const elements = new Map();
const idbRecords = new Map();
let fetchHandler = async () => { throw new Error("unexpected fetch"); };
let randomValuesCalls = 0;
let mathRandomCalls = 0;
let confirmResult = false;
let confirmCalls = 0;

const fakeDoc = {
  body: makeFakeElement("body"),
  documentElement: { setAttribute() {}, dataset: {} },
  activeElement: null,
  querySelector(sel) {
    if (sel.startsWith("#")) {
      const k = sel.slice(1);
      if (!elements.has(k)) elements.set(k, makeFakeElement(k));
      return elements.get(k);
    }
    return makeFakeElement(sel);
  },
  querySelectorAll() { return []; },
  createElement(tag) { return makeFakeElement(tag); },
  addEventListener() {},
};

let failIdbClear = false;
const fakeIndexedDB = {
  open() {
    const req = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      const db = {
        transaction(_store, _mode) {
          const tx = {
            oncomplete: null,
            onerror: null,
            error: new Error("idb unavailable"),
            objectStore() {
              return {
                put(rec) { idbRecords.set(rec.id, rec); queueMicrotask(() => tx.oncomplete?.()); },
                getAll() {
                  const r = { result: Array.from(idbRecords.values()), onsuccess: null, onerror: null };
                  queueMicrotask(() => r.onsuccess?.());
                  return r;
                },
                delete(id) { idbRecords.delete(id); queueMicrotask(() => tx.oncomplete?.()); },
                clear() {
                  if (failIdbClear) { queueMicrotask(() => tx.onerror?.()); return; }
                  idbRecords.clear();
                  queueMicrotask(() => tx.oncomplete?.());
                },
              };
            },
          };
          return tx;
        },
      };
      req.result = db;
      req.onsuccess?.();
    });
    return req;
  },
};

const ctx = {
  console,
  confirm: () => { confirmCalls++; return confirmResult; },
  setTimeout,
  clearTimeout,
  Date,
  Math: Object.create(Math, {
    random: { value: () => { mathRandomCalls++; return 0.123456; } },
  }),
  Intl,
  Uint8Array,
  Array,
  Object,
  String,
  Number,
  Boolean,
  Set,
  Map,
  Error,
  Promise,
  AbortController,
  JSON,
  encodeURIComponent,
  decodeURIComponent,
  URLSearchParams,
  document: fakeDoc,
  navigator: { language: "en-IN", serviceWorker: null },
  localStorage: {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => { storageMap.set(k, String(v)); },
    removeItem: (k) => { storageMap.delete(k); },
  },
  location: { hash: "#/today", origin: "http://localhost", reload() {} },
  history: { replaceState() {} },
  indexedDB: fakeIndexedDB,
  performance: { now: () => Date.now() },
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  requestAnimationFrame: (fn) => setTimeout(fn, 0),
  crypto: {
    // Force testing of the non-randomUUID fallback path (plain HTTP LAN)
    getRandomValues(arr) {
      randomValuesCalls++;
      for (let i = 0; i < arr.length; i++) arr[i] = (i * 37 + 11) & 0xff;
      return arr;
    },
  },
  FormData: class {
    constructor() { this.items = []; }
    append(k, v) { this.items.push([k, v]); }
  },
  fetch: (...args) => fetchHandler(...args),
};
ctx.window = ctx;
ctx.self = ctx;

vm.createContext(ctx);
vm.runInContext(
  code + "\n;globalThis.__appExports = { state, localEntries };",
  ctx,
  { filename: appPath }
);
const { state, localEntries } = ctx.__appExports;

// Legacy offline Ask uses the same dated fixtures as Python/React and only quotes originals.
{
  const fixture=JSON.parse(readFileSync(new URL("./ask_date_fixtures.json",import.meta.url),"utf8"));
  const before=state.entries;
  state.entries=fixture.entries.map(e=>({...e,created_at:e.date+"T08:00:00Z",people:[],themes:[],summary:"Invented unrelated summary"}));
  for(const c of fixture.cases) {
    const result=ctx.localAsk(c.query,c.diary_day);
    assert.equal(JSON.stringify(result.citations.map(r=>r.id)),JSON.stringify(c.ids),c.query);
    assert.ok(!result.answer.includes("Invented"),c.query);
    for(const r of result.citations) assert.ok(state.entries.find(e=>e.id===r.id).transcript.includes(r.quote));
  }
  state.entries=before;
}


// 1. uuid() fallback must use crypto.getRandomValues, never Math.random
const generatedId = ctx.uuid();
assert.match(generatedId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
assert.ok(randomValuesCalls >= 1, "expected crypto.getRandomValues to be called");
assert.equal(mathRandomCalls, 0, "Math.random must never be used for device UUID");

// 2. deleteAll() when offline: attempts server DELETE even if state.backendDown,
// keeps local/IDB intact when DELETE fails, and does NOT show deleteAllDone
ctx.saveLocalEntries([{ id: "local-1", client_id: "c1", date: "2026-12-25", transcript: "Offline thought", is_local: true }]);
idbRecords.set("rec-1", { id: "rec-1", kind: "entry", blob: new Uint8Array([1, 2, 3]), durationMs: 3000 });
state.backendDown = true;

let deleteAttempted = 0;
fetchHandler = async (path, opts) => {
  if (path === "/api/entries" && opts?.method === "DELETE") {
    deleteAttempted++;
    throw new Error("offline");
  }
  throw new Error("unexpected fetch: " + path);
};

const delBtn = makeFakeElement("deleteAllBtn");
await ctx.deleteAll(delBtn); // step 1: arm
assert.ok(delBtn.classList.contains("armed"));
await ctx.deleteAll(delBtn); // step 2: confirm while offline
assert.equal(deleteAttempted, 1, "deleteAll must still call DELETE even when state.backendDown=true");
assert.ok(!lastToast.includes("All your entries are deleted"), "must not falsely report success when offline");
assert.equal(localEntries().length, 1, "offline local entries preserved until server confirms");
assert.equal(idbRecords.size, 1, "pending audio preserved until server confirms");

// 3. deleteAll() when server responds (even though state.backendDown was true):
// clears local entries AND IndexedDB pending audio, and retryPendingAudio uploads 0 blobs
state.backendDown = true;
let audioUploads = 0;
fetchHandler = async (path, opts) => {
  if (path === "/api/entries" && opts?.method === "DELETE") {
    deleteAttempted++;
    return { ok: true, status: 200, json: async () => ({ ok: true, deleted: 1 }) };
  }
  if (String(path).startsWith("/api/entries?")) {
    return { ok: true, status: 200, json: async () => ({ entries: [], generation: 0 }) };
  }
  if (path === "/api/entries/audio") {
    audioUploads++;
    return { ok: true, status: 200, json: async () => ({ entry: { id: 99 } }) };
  }
  throw new Error("unexpected fetch: " + path);
};

await ctx.deleteAll(delBtn); // arm
await ctx.deleteAll(delBtn); // confirm
assert.equal(deleteAttempted, 2);
assert.equal(localEntries().length, 0, "local entries must be cleared");
assert.equal(idbRecords.size, 0, "IndexedDB pending recordings must be cleared");
assert.ok(lastToast.includes("All your entries are deleted"));

await ctx.retryPendingAudio();
assert.equal(audioUploads, 0, "retryPendingAudio must not resurrect deleted recordings");

// 4. syncLocalEntries(): preserves 422/4xx failed entries instead of deleting them, while newer entries sync
state.backendDown = false;
ctx.saveLocalEntries([
  { id: "local-bad", client_id: "c-bad", date: "2026-12-25", transcript: "bad entry", sync_state: "queued", delete_generation: 0, is_local: true },
  { id: "local-ok", client_id: "c-ok", date: "2026-12-25", transcript: "good entry", sync_state: "queued", delete_generation: 0, is_local: true },
]);
fetchHandler = async (path, opts) => {
  if (path === "/api/entries/text") {
    const body = JSON.parse(opts.body);
    if (body.client_id === "c-bad") {
      return { ok: false, status: 422, json: async () => ({ detail: "too long or invalid" }) };
    }
    return { ok: true, status: 200, json: async () => ({ entry: { id: 200 } }) };
  }
  if (String(path).startsWith("/api/entries?")) {
    return { ok: true, status: 200, json: async () => ({ entries: [{ id: 200, date: "2026-12-25", transcript: "good entry" }] }) };
  }
  throw new Error("unexpected fetch: " + path);
};

await ctx.syncLocalEntries();
const remaining = localEntries();
assert.equal(remaining.length, 1, "failed entry must be kept, synced entry removed");
assert.equal(remaining[0].id, "local-bad");
assert.equal(remaining[0].sync_state, "failed");
assert.match(remaining[0].sync_error, /too long or invalid/);

// 5. deleteAll() must treat IndexedDB clear() failure as failed deletion, set persistent wipe barrier,
// and keep BOTH text sync and audio retries suppressed across reload until IDB succeeds
failIdbClear = true;
idbRecords.set("rec-stuck", { id: "rec-stuck", kind: "entry", blob: new Uint8Array([1, 2]), durationMs: 2000 });
ctx.saveLocalEntries([
  { id: "local-before-wipe", client_id: "c-wipe", date: "2026-12-25", transcript: "queued offline note", sync_state: "queued", is_local: true },
]);
lastToast = "";
fetchHandler = async (path, opts) => {
  if (path === "/api/entries" && opts?.method === "DELETE") {
    return { ok: true, status: 200, json: async () => ({ ok: true, deleted: 0, generation: 2 }) };
  }
  if (String(path).startsWith("/api/entries?")) {
    return { ok: true, status: 200, json: async () => ({ entries: [] }) };
  }
  throw new Error("unexpected fetch: " + path);
};
await ctx.deleteAll(delBtn); // arm
await ctx.deleteAll(delBtn); // confirm while IDB fails
assert.ok(!lastToast.includes("All your entries are deleted"), "IDB error must block false success toast");
assert.match(lastToast, /Couldn't finish deleting all entries/);
assert.equal(storageMap.get("aaj_pending_local_wipe"), "true", "persistent wipe marker must be set");
assert.equal(localEntries().length, 0, "queued local text entries cleared once server confirms delete");

// Simulate page reload into a fresh JS VM context while IDB clear() STILL fails,
// and simulate stale offline entry still present in storageMap from another tab/edge case
storageMap.set("aaj_local_entries", JSON.stringify([
  { id: "local-stale-after-reload", client_id: "c-reload", date: "2026-12-25", transcript: "must not upload", sync_state: "queued", is_local: true },
]));
let uploadedAfterReload = 0;
let audioUploadedAfterReload = 0;
const elements2 = new Map();
const fakeDoc2 = {
  body: makeFakeElement("body"),
  documentElement: makeFakeElement("html"),
  activeElement: null,
  querySelector(sel) {
    if (sel.startsWith("#")) {
      const k = sel.slice(1);
      if (!elements2.has(k)) elements2.set(k, makeFakeElement(k));
      return elements2.get(k);
    }
    return makeFakeElement(sel);
  },
  querySelectorAll() { return []; },
  createElement(tag) { return makeFakeElement(tag); },
  addEventListener() {},
};
let micRetryShown = false;
const onlineListeners = [];
const ctx2 = {
  ...ctx,
  document: fakeDoc2,
  addEventListener(ev, fn) { if (ev === "online") onlineListeners.push(fn); },
  fetch: async (path, opts) => {
    if (path === "/api/entries/text") { uploadedAfterReload++; return { ok: true, status: 200, json: async () => ({ entry: { id: 1 } }) }; }
    if (path === "/api/entries/audio") { audioUploadedAfterReload++; return { ok: true, status: 200, json: async () => ({ entry: { id: 2 } }) }; }
    if (path === "/health") return { ok: true, status: 200, json: async () => ({ ok: true, key_configured: false }) };
    if (path === "/api/prompts") return { ok: true, status: 200, json: async () => ({ prompts: [] }) };
    if (String(path).startsWith("/api/entries?")) return { ok: true, status: 200, json: async () => ({ entries: [] }) };
    throw new Error("unexpected reload fetch: " + path + " " + opts?.method);
  },
};
ctx2.window = ctx2;
ctx2.self = ctx2;
vm.createContext(ctx2);
vm.runInContext(code + "\n;globalThis.__exports2 = { localEntries, pendingLocalWipe };", ctx2, { filename: appPath });
const origMicEl = fakeDoc2.querySelector("#micMsg");
origMicEl.append = () => { micRetryShown = true; };

await ctx2.init();
await new Promise((r) => setTimeout(r, 30));
assert.equal(uploadedAfterReload, 0, "local entries must NOT upload after reload while wipe is pending");
assert.equal(audioUploadedAfterReload, 0, "pending audio must NOT upload after reload while wipe is pending");
assert.equal(micRetryShown, false, "pending audio retry UI must NOT show while wipe is pending");
assert.equal(ctx2.__exports2.pendingLocalWipe(), true);

// Even firing online event while IDB still fails must upload nothing
for (const fn of onlineListeners) fn();
await new Promise((r) => setTimeout(r, 30));
assert.equal(uploadedAfterReload, 0);
assert.equal(audioUploadedAfterReload, 0);

// Now IndexedDB recovers: next retry / sync clears IDB + clears wipe barrier without uploading old data
failIdbClear = false;
for (const fn of onlineListeners) fn();
await new Promise((r) => setTimeout(r, 30));
assert.equal(idbRecords.size, 0, "recovered IndexedDB must finish clearing stuck recordings");
assert.equal(ctx2.__exports2.localEntries().length, 0);
assert.equal(ctx2.__exports2.pendingLocalWipe(), false, "wipe barrier clears once IDB cleanup completes");
assert.equal(uploadedAfterReload, 0);
assert.equal(audioUploadedAfterReload, 0);

// 6. syncLocalEntries() receiving 409 conflict (deleted while in-flight) discards stale draft cleanly
ctx.saveLocalEntries([
  { id: "local-stale", client_id: "c-stale", date: "2026-12-25", transcript: "stale entry", sync_state: "queued", delete_generation: 0, is_local: true },
]);
fetchHandler = async (path) => {
  if (path === "/api/entries/text") {
    return { ok: false, status: 409, json: async () => ({ detail: "Diary was cleared while saving this entry." }) };
  }
  throw new Error("unexpected fetch: " + path);
};
await ctx.syncLocalEntries();
assert.equal(localEntries().length, 0);

// 7. Unknown-generation offline text entries require explicit consent before rebasing.
ctx.saveLocalEntries([
  { id: "local-unknown", client_id: "c-unknown", date: "2026-12-25",
    transcript: "saved before first connection", sync_state: "queued",
    delete_generation: null, is_local: true },
]);
state.backendDown = false;
state.deleteGeneration = null;
let unknownTextUploads = 0;
fetchHandler = async (path, opts) => {
  if (path === "/api/entries/generation")
    return { ok: true, status: 200, json: async () => ({ generation: 7 }) };
  if (String(path).startsWith("/api/entries?"))
    return { ok: true, status: 200, json: async () => ({ entries: [], generation: 7 }) };
  if (path === "/api/entries/text") {
    unknownTextUploads++;
    assert.equal(JSON.parse(opts.body).delete_generation, 7);
    return { ok: true, status: 200, json: async () => ({ entry: { id: 701 } }) };
  }
  throw new Error("unexpected fetch: " + path);
};
confirmResult = false;
await ctx.syncLocalEntries();
assert.equal(unknownTextUploads, 0, "unknown-generation entries must not sync without consent");
assert.equal(localEntries()[0].delete_generation, null, "declining must preserve the unknown generation");
confirmResult = true;
await ctx.syncLocalEntries();
assert.equal(unknownTextUploads, 1, "explicitly approved unknown-generation entry should sync");
assert.equal(localEntries().length, 0, "successfully synced entry should be removed");

// 8. Pending audio without a generation must remain in IndexedDB until explicit approval.
idbRecords.set("rec-unknown", {
  id: "rec-unknown", kind: "entry", blob: new Uint8Array([1, 2, 3]),
  durationMs: 3000, delete_generation: null, written_at: "2026-12-25T10:00:00Z",
});
state.deleteGeneration = null;
let unknownAudioUploads = 0;
fetchHandler = async (path, opts) => {
  if (path === "/api/entries/generation")
    return { ok: true, status: 200, json: async () => ({ generation: 8 }) };
  if (String(path).startsWith("/api/entries?"))
    return { ok: true, status: 200, json: async () => ({ entries: [], generation: 8 }) };
  if (path === "/api/entries/audio") {
    unknownAudioUploads++;
    assert.ok(opts.body.items.some(([k, v]) => k === "delete_generation" && v === "8"));
    return { ok: true, status: 200, json: async () => ({ entry: { id: 801 } }) };
  }
  throw new Error("unexpected fetch: " + path);
};
confirmResult = false;
await ctx.retryPendingAudio();
assert.equal(unknownAudioUploads, 0, "unknown-generation audio must not upload without consent");
assert.ok(idbRecords.has("rec-unknown"), "declining must retain pending audio");
confirmResult = true;
await ctx.retryPendingAudio();
assert.equal(unknownAudioUploads, 1, "approved pending audio should upload");
assert.ok(!idbRecords.has("rec-unknown"), "uploaded audio should be removed from IndexedDB");

console.log("JS_HARNESS_OK");
