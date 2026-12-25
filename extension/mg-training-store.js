/**
 * Metric Glance training-data store.
 *
 * The only code that reads or writes the saved training examples.
 * browser.storage.local has no transactions, so two contexts that each read,
 * change and write back the same key can overwrite each other's work (two tabs
 * saving at once, or a tab saving while the uploader deletes what it sent).
 * Content scripts and the options page therefore send messages here, the
 * uploader calls the functions directly, and everything runs one at a time
 * through one queue.
 *
 * The examples are kept in pieces of up to PIECE_SIZE records, because Firefox
 * rewrites a whole key on every change and sends its old and new value to every
 * open tab. With all examples under one key, saving one more took half a second
 * and froze pages once there were thousands.
 *   mgTraining:<id>   one piece, an array of records
 *   mgTrainingIndex   { next, corrected, seen, auto }: the next free id, and for
 *                     each tier its pieces in order, oldest first, as [id, count]
 * A piece and the index are always written in the same storage.set(), which
 * Firefox applies as a whole or not at all, so they cannot disagree.
 *
 * Up to v0.49.0 all examples were under the key `mgTraining`; see moveOld().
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
  const PIECE_SIZE = 50;
  const INDEX = "mgTrainingIndex";
  const OLD = "mgTraining";
  const keyOf = (id) => "mgTraining:" + id;
  const total = (pieces) => pieces.reduce((n, [, count]) => n + count, 0);

  // Always returns the tiered shape. The oldest format, a flat array, is routed
  // into tiers by label.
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

  // Run one job at a time. A failed read or write rejects the job instead of
  // carrying on with an empty store.
  let queue = Promise.resolve();
  function enqueue(job) {
    const run = queue.then(job);
    queue = run.catch(() => {}); // one failure must not block later jobs
    return run;
  }

  async function readPieces(ids) {
    if (!ids.length) return {};
    const res = await storage.get(Object.fromEntries(ids.map((id) => [keyOf(id), []])));
    return Object.fromEntries(ids.map((id) => [id, res[keyOf(id)] || []]));
  }
  const allIds = (index) => TIERS.flatMap((t) => index[t].map(([id]) => id));

  // Write changed pieces ({ id: records }) with the index. Emptied pieces leave
  // the index, and are written empty first so their records are gone even if
  // removing the key fails.
  async function save(index, pieces) {
    const items = {};
    for (const id of Object.keys(pieces)) items[keyOf(id)] = pieces[id];
    for (const t of TIERS) {
      index[t] = index[t]
        .map(([id, count]) => [id, pieces[id] ? pieces[id].length : count])
        .filter(([, count]) => count);
    }
    items[INDEX] = index;
    await storage.set(items);
    const empty = Object.keys(pieces).filter((id) => !pieces[id].length).map(keyOf);
    if (empty.length) await storage.remove(empty).catch(() => {});
  }

  // The index, after moving any examples still in the old format.
  async function openIndex() {
    const res = await storage.get({ [INDEX]: null, [OLD]: null });
    const index = res[INDEX] || { next: 1, corrected: [], seen: [], auto: [] };
    return res[OLD] ? moveOld(index, normalize(res[OLD])) : index;
  }

  // Copy the examples from the old key into pieces, check the copy, and only
  // then let go of the original, in the same write that puts the pieces in the
  // index. Interrupted before that write, the next start finds the original and
  // the same index and repeats the move over the same ids, so nothing is lost
  // or doubled. Also picks up examples saved by an older version in between.
  async function moveOld(index, old) {
    const next = { ...index };
    const items = {};
    for (const t of TIERS) {
      next[t] = index[t].slice();
      for (let i = 0; i < old[t].length; i += PIECE_SIZE) {
        const records = old[t].slice(i, i + PIECE_SIZE);
        const id = next.next++;
        items[keyOf(id)] = records;
        next[t].push([id, records.length]);
      }
    }
    const keys = Object.keys(items);
    if (keys.length) {
      await storage.set(items);
      const copy = await storage.get(Object.fromEntries(keys.map((k) => [k, null])));
      for (const k of keys) {
        if (JSON.stringify(copy[k]) !== JSON.stringify(items[k])) throw new Error("training data copy differs");
      }
    }
    await storage.set({ [INDEX]: next, [OLD]: null });
    await storage.remove(OLD).catch(() => {});
    return next;
  }

  // Add records to the last piece of their tier, starting new pieces as needed,
  // and drop the oldest ones over the cap. `repeat` says some may be stored
  // already (a sender that never heard back sends again): those are looked for
  // in every piece and skipped.
  function append(records, repeat) {
    return enqueue(async () => {
      const index = await openIndex();
      const have = new Set();
      if (repeat) {
        for (const piece of Object.values(await readPieces(allIds(index)))) {
          for (const r of piece) if (r && r._page) have.add(r._page + ":" + r._uid);
        }
      }
      const fresh = { corrected: [], seen: [], auto: [] };
      for (const r of records) {
        if (!r || (r._page && have.has(r._page + ":" + r._uid))) continue;
        (fresh[r.tier] || fresh.corrected).push(r);
      }
      const changed = {};
      for (const t of TIERS) {
        const list = index[t];
        const last = list[list.length - 1];
        if (fresh[t].length && last && last[1] < PIECE_SIZE) {
          const piece = (await readPieces([last[0]]))[last[0]];
          changed[last[0]] = piece.concat(fresh[t].splice(0, PIECE_SIZE - last[1]));
          last[1] = changed[last[0]].length;
        }
        while (fresh[t].length) {
          const id = index.next++;
          changed[id] = fresh[t].splice(0, PIECE_SIZE);
          list.push([id, changed[id].length]);
        }
        let over = total(list) - CAPS[t];
        for (let i = 0; over > 0; i++) {
          const [id, count] = list[i];
          const drop = Math.min(over, count);
          const piece = changed[id] || (await readPieces([id]))[id];
          changed[id] = piece.slice(drop);
          over -= drop;
        }
      }
      if (Object.keys(changed).length) await save(index, changed);
    });
  }

  // Delete the records `match` says yes to, wherever they are.
  function remove(match) {
    return enqueue(async () => {
      const index = await openIndex();
      const pieces = await readPieces(allIds(index));
      const changed = {};
      for (const id of Object.keys(pieces)) {
        const kept = pieces[id].filter((r) => !match(r));
        if (kept.length !== pieces[id].length) changed[id] = kept;
      }
      if (Object.keys(changed).length) await save(index, changed);
    });
  }

  // Drop the records one page load produced with uids in (lo, hi].
  function retract(page, lo, hi) {
    return remove((r) => r && r._page === page && r._uid > lo && r._uid <= hi);
  }

  function clear() {
    return enqueue(async () => {
      const index = await openIndex();
      await save(index, Object.fromEntries(allIds(index).map((id) => [id, []])));
    });
  }

  // Everything, as { corrected: [], seen: [], auto: [] }.
  function read() {
    return enqueue(async () => {
      const index = await openIndex();
      const pieces = await readPieces(allIds(index));
      return Object.fromEntries(TIERS.map((t) => [t, index[t].flatMap(([id]) => pieces[id])]));
    });
  }

  function count() {
    return enqueue(async () => {
      const index = await openIndex();
      return Object.fromEntries(TIERS.map((t) => [t, total(index[t])]));
    });
  }

  self.mgTrainingStore = { append, remove, retract, clear, read, count };

  if (ext.runtime && ext.runtime.onMessage) {
    ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      let job = null;
      if (msg && msg.type === "mg-training-append" && Array.isArray(msg.records)) job = append(msg.records, msg.repeat);
      else if (msg && msg.type === "mg-training-retract" && msg.page) job = retract(msg.page, msg.lo, msg.hi);
      else if (msg && msg.type === "mg-training-clear") job = clear();
      else if (msg && msg.type === "mg-training-read") job = read().then((store) => ({ store }));
      else if (msg && msg.type === "mg-training-count") job = count().then((counts) => ({ counts }));
      if (!job) return undefined;
      job.then((out) => sendResponse({ ok: true, ...out }), () => sendResponse({ ok: false }));
      return true; // async response
    });
  }
})();
