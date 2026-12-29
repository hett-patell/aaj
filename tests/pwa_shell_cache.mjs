// Exercise the registered handlers with two public releases, never on a live origin.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const scope = "https://diary.test/";
const files = { react: "frontend/public/sw.js", legacy: "web/sw.js" };
const kind = process.argv[2];
const worker = await readFile(new URL("../" + files[kind], import.meta.url), "utf8");
const version = worker.match(/const VERSION = "([^"]+)"/)[1];
const localURL = value => new URL(typeof value === "string" ? value : value.url, scope).href;
const oldJS = kind === "react" ? "/assets/diary-old.js" : "/app.js?v=" + version.slice(4);

function browser() {
  let online = true;
  let edition = "old";
  const handlers = new Map(), stores = new Map();
  const self = {
    location: new URL("sw.js", scope), registration: {scope}, clients: {claim: async () => {}},
    skipWaiting: async () => {}, addEventListener(type, cb) { handlers.set(type, cb); }
  };
  const fetch = async request => {
    if (!online) throw new TypeError("offline");
    const path = new URL(localURL(request)).pathname;
    if (["/", "/index.html", "/landing", "/landing.html"].includes(path)) {
      const legacyLanding = kind === "legacy" && path.startsWith("/landing");
      return new Response(legacyLanding ? "Aaj landing page" : '<script src="' +
        (edition === "old" ? oldJS : "/assets/diary-new.js") + '"></script>',
        {headers: {"Content-Type": "text/html"}});
    }
    return new Response("public asset " + path);
  };
  class Cache {
    data = new Map();
    async match(req) {return this.data.get(localURL(req))?.clone();}
    async put(req, res) {this.data.set(localURL(req), res.clone());}
    async add(req) {await this.put(req, await fetch(req));}
    async addAll(reqs) {await Promise.all(reqs.map(req => this.add(req)));}
  }
  const caches = {
    async open(key) {if (!stores.has(key)) stores.set(key, new Cache()); return stores.get(key);},
    async keys() {return [...stores.keys()];},
    async delete(key) {return stores.delete(key);},
    async match(req) {for (const s of stores.values()) {const res = await s.match(req); if (res) return res;}}
  };
  class Request {constructor(url, options) {this.url = localURL(url); Object.assign(this, options);}}
  vm.runInNewContext(worker.replace("const BUILD_ASSETS = [];",
      'const BUILD_ASSETS = ["./assets/diary-old.js"];'),
    {self, clients:self.clients, caches, fetch, URL, Request, Response, console});
  const fire = async (type, request = null) => {
    const waits = []; let response;
    handlers.get(type)({request, respondWith(p) {response=p;}, waitUntil(p) {waits.push(p);}});
    const r = await response;
    await Promise.all(waits);
    return r;
  };
  return {caches, fire, get: (url, mode = "cors") => fire("fetch", {method:"GET", mode, url:localURL(url)}),
    offline() {online=false;}, updateOrigin() {edition="new";}};
}

test("offline entry and its chunks stay from one installed release", async () => {
  const b=browser();
  await b.fire("install");
  b.updateOrigin(); // N+1 is live, but this client still runs worker N.
  assert.ok((await (await b.get("/", "navigate")).text()).includes("diary-new"));
  b.offline();
  const html = await (await b.get("/", "navigate")).text();
  assert.ok(html.includes(oldJS), "the old cache must not be overwritten with N+1 HTML");
  assert.ok((await (await b.get(oldJS)).text()).includes("public asset"));
  if (kind === "legacy")
    assert.equal(await (await b.get("/landing", "navigate")).text(), "Aaj landing page");
});

test("activation removes only obsolete Aaj shell versions", async () => {
  const b=browser(), foreign=await b.caches.open("another-app");
  await foreign.put("/index.html", new Response("another app's page"));
  await b.caches.open("aaj-20261220-v4");
  await b.caches.open("aaj-drafts"); // not a versioned shell
  await b.fire("install"); await b.fire("activate");
  assert.deepEqual((await b.caches.keys()).sort(), ["another-app","aaj-drafts",version].sort());
  b.offline();
  assert.ok((await (await b.get("/", "navigate")).text()).includes(oldJS));
});

test("only Aaj public assets and app navigations are handled", async () => {
  const b=browser(); await b.fire("install");
  for (const [url,mode] of [["/api/entries","cors"],["/health","cors"],["/api","navigate"],
      ["/docs","navigate"],["/other-app/page","cors"],["/icon.svg?other=1","cors"]]) {
    assert.equal(await b.get(url, mode), undefined, url + " should reach its own network handler");
  }
});
