/**
 * Metric Glance training-data store.
 *
 * The only code that writes `mgTraining`. browser.storage.local has no
 * transactions, so two contexts that each read, change and write back the same
 * key can overwrite each other's work (two tabs saving at once, or a tab saving
 * while the uploader deletes what it sent). Content scripts and the options
 * page therefore send their changes here as messages, the uploader calls
 * update() directly, and everything runs one at a time through one queue.
 *
 * Loaded before mg-uploader.js (see "background" in manifest.json).
 */
(function () {
  "use strict";

  const ext =
    (typeof browser !== "undefined" && browser) ||
    (typeof chrome !== "undefined" && chrome);
  if (!ext || !ext.storage || !ext.storage.local) return;
  const storage = ext.storage.local;

  const TIERS = ["corrected", "seen", "auto"];
  const CAPS = { corrected: 6000, seen: 4000, auto: 2000 };

  // Always returns the tiered shape. The old flat-array format is routed into
  // tiers by label.
  function normalize(store) {
    const out = { corrected: [], seen: [], auto: [] };
    if (Array.isArray(store)) {
      for (const r of store) {
        const l = (r && r.label) || "";
        const t = l.indexOf("auto:") === 0 ? "auto" : (l.indexOf("seen:") === 0 ? "seen" : "corrected");
        out[t].push(r);
      }
      return out;
    }
    if (store && typeof store === "object") {
      for (const t of TIERS) if (Array.isArray(store[t])) out[t] = store[t];
    }
    return out;
  }

  // Run one read-change-write at a time. `mutate` gets the current store and
  // returns the next one, or a falsy value to leave storage alone. A failed
  // read rejects instead of carrying on with an empty store, which would wipe
  // everything on the write that follows.
  let queue = Promise.resolve();
  function update(mutate) {
    const run = queue.then(async () => {
      const res = await storage.get({ mgTraining: {} });
      const next = mutate(normalize(res && res.mgTraining));
      if (next) await storage.set({ mgTraining: next });
    });
    queue = run.catch(() => {}); // one failure must not block later changes
    return run;
  }

  // Appending is safe to repeat: a sender that never heard back sends again, so
  // records already stored (same page load, same uid) are skipped.
  function append(records) {
    return update((store) => {
      const have = new Set();
      for (const t of TIERS) for (const r of store[t]) if (r && r._page) have.add(r._page + ":" + r._uid);
      for (const r of records) {
        if (!r || (r._page && have.has(r._page + ":" + r._uid))) continue;
        (store[r.tier] || store.corrected).push(r);
      }
      for (const t of TIERS) if (store[t].length > CAPS[t]) store[t].splice(0, store[t].length - CAPS[t]);
      return store;
    });
  }

  // Drop the records one page load produced with uids in (lo, hi].
  function retract(page, lo, hi) {
    return update((store) => {
      let changed = false;
      for (const t of TIERS) {
        const kept = store[t].filter((r) => !(r && r._page === page && r._uid > lo && r._uid <= hi));
        if (kept.length !== store[t].length) { store[t] = kept; changed = true; }
      }
      return changed ? store : null;
    });
  }

  function clear() {
    return update(() => ({ corrected: [], seen: [], auto: [] }));
  }

  self.mgTrainingStore = { update, append, retract, clear, normalize };

  if (ext.runtime && ext.runtime.onMessage) {
    ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      let job = null;
      if (msg && msg.type === "mg-training-append" && Array.isArray(msg.records)) job = append(msg.records);
      else if (msg && msg.type === "mg-training-retract" && msg.page) job = retract(msg.page, msg.lo, msg.hi);
      else if (msg && msg.type === "mg-training-clear") job = clear();
      if (!job) return undefined;
      job.then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
      return true; // async response
    });
  }
})();
