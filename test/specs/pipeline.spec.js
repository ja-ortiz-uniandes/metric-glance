// The training-data path without a browser: the background store, the uploader
// and the Worker, run against each other with in-memory storage and database.
// No network: the uploader's fetch is handed straight to the Worker.

const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { webcrypto } = require("crypto");
const { EXT_DIR } = require("../helpers");

const read = (...p) => fs.readFileSync(path.join(...p), "utf8");
const later = () => new Promise((r) => setTimeout(r, 1));

// The background page: slow storage (so overlapping writes really overlap),
// with whatever scripts the test needs.
function background(stored, extra) {
  const listeners = [];
  const local = {
    async get(defaults) { await later(); return structuredClone({ ...defaults, ...Object.fromEntries(Object.entries(stored).filter(([k]) => k in defaults)) }); },
    async set(obj) { const copy = structuredClone(obj); await later(); Object.assign(stored, copy); },
    async remove(keys) { await later(); for (const k of [].concat(keys)) delete stored[k]; },
  };
  const ctx = vm.createContext({
    browser: { storage: { local }, runtime: { onMessage: { addListener: (f) => listeners.push(f) } }, ...(extra && extra.browser) },
    crypto: webcrypto, TextEncoder, Response, setTimeout: () => 0, structuredClone, console,
    ...(extra && extra.globals),
  });
  ctx.self = ctx;
  return {
    load: (name) => vm.runInContext(read(EXT_DIR, name), ctx, { filename: name }),
    send: (msg) => new Promise((resolve) => { for (const f of listeners) f(msg, {}, resolve); }),
    ctx,
  };
}

function worker(used) {
  const mod = { exports: {} };
  const src = read(EXT_DIR, "..", "collect", "worker.js").replace("export default", "module.exports =");
  vm.runInNewContext(src, { module: mod, crypto: webcrypto, TextEncoder, Response, console });
  const rows = [];
  const env = {
    MG_HMAC_SECRET: /CLIENT_SECRET = "([^"]+)"/.exec(read(EXT_DIR, "mg-uploader.js"))[1],
    DB: {
      prepare: (sql) => ({ bind: (...args) => ({ args, first: async () => ({ n: used + rows.length }), sql }) }),
      batch: async (stmts) => stmts.map((s) => { rows.push(s.args); return { meta: { changes: 1 } }; }),
    },
  };
  return { rows, fetch: (url, init) => mod.exports.fetch(new Request(url, init), env) };
}

const record = (n, text) => ({
  label: "unit", tier: "corrected", span: "5 miles", num: 5, unit: "miles", unit_id: "mi",
  before: (text || "").slice(0, 400), after: (text || "").slice(0, 200), sentence: (text || "").slice(0, 300),
  span_start: 0, span_end: 7, url: "example.com", ts: 1000 + n, _page: "p", _uid: n,
});
// What is stored, read the way the add-on does.
function kept(stored) {
  const bg = background(stored);
  bg.load("mg-training-store.js");
  return bg.ctx.mgTrainingStore.read();
}
const corrected = async (stored) => (await kept(stored)).corrected;
const many = (n) => Array.from({ length: n }, (_, i) => record(i));
const granted = { permissions: { contains: async () => true } };

test("tabs saving at the same moment all keep their records", async () => {
  const stored = {};
  const bg = background(stored);
  bg.load("mg-training-store.js");
  await Promise.all(Array.from({ length: 20 }, (_, tab) =>
    bg.send({ type: "mg-training-append", records: [{ ...record(1), _page: "tab" + tab }] })));
  expect(await corrected(stored)).toHaveLength(20);
  // A repeat after a lost reply adds nothing, however much was saved since.
  await bg.send({ type: "mg-training-append", records: many(120) });
  await bg.send({ type: "mg-training-append", records: [{ ...record(1), _page: "tab3" }], repeat: true });
  expect(await corrected(stored)).toHaveLength(140);
  await bg.send({ type: "mg-training-retract", page: "tab3", lo: 0, hi: 1 });
  expect((await corrected(stored)).map((r) => r._page)).not.toContain("tab3");
  expect(await corrected(stored)).toHaveLength(139);
});

test("a failed read never wipes what is stored", async () => {
  const stored = { mgTraining: { corrected: [record(1)], seen: [], auto: [] } };
  const bg = background(stored);
  bg.load("mg-training-store.js");
  const get = bg.ctx.browser.storage.local.get;
  bg.ctx.browser.storage.local.get = async () => { throw new Error("read failed"); };
  expect(await bg.send({ type: "mg-training-append", records: [record(2)] })).toEqual({ ok: false });
  bg.ctx.browser.storage.local.get = get;
  expect(await bg.send({ type: "mg-training-append", records: [record(3)] })).toEqual({ ok: true });
  expect((await corrected(stored)).map((r) => r._uid)).toEqual([1, 3]);
});

const oldStore = () => ({
  corrected: many(130),
  seen: many(60).map((r) => ({ ...r, tier: "seen", _page: "s" })),
  auto: many(3).map((r) => ({ ...r, tier: "auto", _page: "a" })),
});

test("examples in the old format are moved whole", async () => {
  const stored = { mgTraining: oldStore() };
  expect(await kept(stored)).toEqual(oldStore());
  expect(stored).not.toHaveProperty("mgTraining");
  const flat = { mgTraining: [record(1), { ...record(2), label: "seen:mi" }] }; // the oldest format
  expect(await kept(flat)).toEqual({ corrected: [record(1)], seen: [{ ...record(2), label: "seen:mi" }], auto: [] });
});

test("a move cut short at any step loses and doubles nothing", async () => {
  // Steps: write the pieces, read them back, switch over, remove the old key.
  for (const [call, nth] of [["set", 1], ["get", 2], ["set", 2], ["remove", 1]]) {
    for (const applied of [false, true]) { // stopped just before or just after it
      const stored = { mgTraining: oldStore() };
      const bg = background(stored);
      const local = bg.ctx.browser.storage.local;
      const real = local[call];
      let calls = 0;
      local[call] = async (arg) => {
        if (++calls < nth) return real(arg);
        if (applied) await real(arg);
        for (const k of ["get", "set", "remove"]) local[k] = () => new Promise(() => {}); // the browser is gone
        return new Promise(() => {});
      };
      bg.load("mg-training-store.js");
      bg.ctx.mgTrainingStore.count();
      await expect.poll(() => calls).toBe(nth);
      await new Promise((r) => setTimeout(r, 10));
      expect(await kept(stored), call + nth + applied).toEqual(oldStore());
    }
  }
});

test("a copy that does not match keeps the original", async () => {
  const stored = { mgTraining: oldStore() };
  const bg = background(stored);
  const local = bg.ctx.browser.storage.local;
  const { set } = local;
  local.set = async (items) => { const [first] = Object.keys(items); await set({ ...items, [first]: items[first].slice(1) }); };
  bg.load("mg-training-store.js");
  expect(await bg.send({ type: "mg-training-append", records: [record(500)] })).toEqual({ ok: false });
  expect(stored.mgTraining).toEqual(oldStore());
});

test("examples saved by an older version in between are picked up", async () => {
  const stored = { mgTraining: { corrected: many(70), seen: [], auto: [] } };
  await kept(stored);
  stored.mgTraining = { corrected: [record(500)], seen: [], auto: [] };
  expect((await corrected(stored)).map((r) => r._uid)).toEqual([...Array(70).keys(), 500]);
});

test("saving one example rewrites only its own piece", async () => {
  const stored = { mgTraining: { corrected: many(5990), seen: [], auto: [] } };
  const bg = background(stored);
  bg.load("mg-training-store.js");
  await bg.ctx.mgTrainingStore.count();
  const written = [];
  const { set } = bg.ctx.browser.storage.local;
  bg.ctx.browser.storage.local.set = (items) => { written.push(items); return set(items); };
  await bg.send({ type: "mg-training-append", records: [record(7000)] });
  expect(written).toHaveLength(1);
  expect(Object.values(written[0]).filter(Array.isArray).map((p) => p.length)).toEqual([41]);
  // Over the cap the oldest go, and only as many as needed.
  await bg.send({ type: "mg-training-append", records: Array.from({ length: 69 }, (_, i) => record(8000 + i)) });
  const uids = (await corrected(stored)).map((r) => r._uid);
  expect(uids).toHaveLength(6000);
  expect([uids[0], uids.at(-1)]).toEqual([60, 8068]);
  expect((await bg.send({ type: "mg-training-count" })).counts).toEqual({ corrected: 6000, seen: 0, auto: 0 });
});

test("deleting the examples leaves none behind", async () => {
  const stored = { mgTraining: oldStore() };
  const bg = background(stored);
  bg.load("mg-training-store.js");
  await bg.send({ type: "mg-training-append", records: many(3) });
  bg.ctx.browser.storage.local.remove = async () => { throw new Error("no"); }; // even then
  expect(await bg.send({ type: "mg-training-clear" })).toEqual({ ok: true });
  expect(JSON.stringify(stored)).not.toContain("miles");
  await bg.send({ type: "mg-training-append", records: [record(9)] });
  expect(await kept(stored)).toEqual({ corrected: [record(9)], seen: [], auto: [] });
});

async function upload(stored, server) {
  const sizes = [];
  const bg = background(stored, {
    browser: granted,
    globals: { fetch: async (url, init) => { sizes.push(Buffer.byteLength(init.body)); return server.fetch(url, init); } },
  });
  bg.load("mg-training-store.js");
  bg.load("mg-uploader.js");
  await bg.send({ type: "mg-upload-now" });
  return sizes;
}

test("uploads text that takes several bytes a character", async () => {
  const text = "\u65E5\u672C\u8A9E".repeat(200);
  const stored = { mgTraining: { corrected: Array.from({ length: 150 }, (_, i) => record(i, text)), seen: [], auto: [] } };
  const server = worker(0);
  const sizes = await upload(stored, server);
  expect(Math.max(...sizes)).toBeLessThanOrEqual(256 * 1024);
  expect(server.rows.length).toBeGreaterThan(0);
  expect((await corrected(stored)).length + server.rows.length).toBe(150);
});

test("sends a smaller batch when the server says it is too large", async () => {
  const stored = { mgTraining: { corrected: Array.from({ length: 80 }, (_, i) => record(i)), seen: [], auto: [] } };
  const server = worker(0);
  const picky = { rows: server.rows, fetch: (u, i) => JSON.parse(i.body).records.length > 30
    ? Promise.resolve(new Response("{}", { status: 413 })) : server.fetch(u, i) };
  await upload(stored, picky);
  expect(server.rows.length).toBeGreaterThan(0);
  expect((await corrected(stored)).length + server.rows.length).toBe(80);
});

test("near the daily cap it sends what fits and keeps the rest", async () => {
  const stored = { mgTraining: { corrected: Array.from({ length: 100 }, (_, i) => record(i)), seen: [], auto: [] } };
  const server = worker(1950);
  await upload(stored, server);
  expect(server.rows).toHaveLength(50);
  expect((await corrected(stored)).map((r) => r._uid)).toEqual(Array.from({ length: 50 }, (_, i) => i + 50));
});

test("at the daily cap it keeps everything and stops asking", async () => {
  const stored = { mgTraining: { corrected: Array.from({ length: 100 }, (_, i) => record(i)), seen: [], auto: [] } };
  const server = worker(2000);
  expect(await upload(stored, server)).toHaveLength(1);
  expect(server.rows).toHaveLength(0);
  expect(await corrected(stored)).toHaveLength(100);
});

test("a restarted background page does not repeat its hourly and daily jobs", async () => {
  const stored = { mgTraining: { corrected: Array.from({ length: 250 }, (_, i) => record(i)), seen: [], auto: [] } };
  const server = worker(0);
  const calls = { upload: 0, policy: 0, alarms: 0 };
  const alarms = {};
  const wake = async () => {
    const timers = [];
    const bg = background(stored, {
      browser: { ...granted, alarms: {
        get: async (n) => alarms[n], create: (n, a) => { alarms[n] = a; calls.alarms++; }, onAlarm: { addListener() {} },
      } },
      globals: {
        setTimeout: (f) => timers.push(f),
        fetch: async (url, init) => {
          if (init.method === "POST") { calls.upload++; return server.fetch(url, init); }
          calls.policy++;
          return new Response('<meta name="mg-privacy-version" content="2026-12-24">');
        },
      },
    });
    for (const f of ["mg-training-store.js", "mg-uploader.js", "mg-privacy-watch.js"]) bg.load(f);
    for (const f of timers) await f();
    await later();
  };
  await wake();
  expect(calls).toEqual({ upload: 3, policy: 1, alarms: 2 }); // the whole backlog, in batches
  expect(server.rows).toHaveLength(250);
  const tab = background(stored);
  tab.load("mg-training-store.js");
  await tab.send({ type: "mg-training-append", records: [record(999)] });
  await wake();
  await wake();
  expect(calls).toEqual({ upload: 3, policy: 1, alarms: 2 });
  stored.mgUploadAt -= 61 * 60000;
  await wake();
  expect(calls).toEqual({ upload: 4, policy: 1, alarms: 2 });
});

test("the shipped policy version matches the published page", () => {
  const page = /name="mg-privacy-version" content="([^"]+)"/.exec(read(EXT_DIR, "..", "docs", "privacy.html"))[1];
  const shipped = /CURRENT_PRIVACY_VERSION = "([^"]+)"/.exec(read(EXT_DIR, "mg-privacy-watch.js"))[1];
  expect(shipped).toBe(page);
});
