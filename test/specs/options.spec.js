// The training-data section of the settings page: count, export and delete.

const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const { EXT_DIR } = require("../helpers");

test("counts, exports and deletes the examples", async ({ page }) => {
  const example = (tier, n) => ({ tier, label: tier, span: tier + " " + n, ts: n });
  const old = {
    corrected: Array.from({ length: 60 }, (_, n) => example("corrected", n)),
    seen: [example("seen", 1), example("seen", 2)],
    auto: [example("auto", 1)],
  };
  // The page and the background store, sharing one storage.
  await page.addInitScript((stored) => {
    const listeners = [];
    const none = { addListener() {} };
    window.browser = {
      storage: {
        local: {
          get: async (d) => structuredClone({ ...d, ...Object.fromEntries(Object.entries(stored).filter(([k]) => k in d)) }),
          set: async (o) => { Object.assign(stored, structuredClone(o)); },
          remove: async (keys) => { for (const k of [].concat(keys)) delete stored[k]; },
        },
        onChanged: none,
      },
      runtime: {
        onMessage: { addListener: (f) => listeners.push(f) },
        sendMessage: (msg) => new Promise((resolve) => { if (!listeners.some((f) => f(msg, {}, resolve))) resolve(); }),
      },
    };
  }, { mgTraining: old });
  await page.addInitScript({ path: path.join(EXT_DIR, "mg-training-store.js") });
  await page.goto(pathToFileURL(path.join(EXT_DIR, "options.html")).href);

  await expect(page.locator("#counts")).toContainText("63 examples");
  await expect(page.locator("#counts")).toContainText("60 corrected");
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export").click()]);
  expect(JSON.parse(fs.readFileSync(await download.path(), "utf8"))).toEqual(old);
  await page.locator("#clear").click();
  await expect(page.locator("#counts")).toHaveText("No training examples recorded yet.");
});
