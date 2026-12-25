// Undo takes back one change: its own training records and its own rule,
// and nothing that belongs to another page, tab or site.

const { test, expect } = require("@playwright/test");
const { loadMarkup, MARK } = require("../helpers");

const stored = (page, key) => page.evaluate((k) => browser.storage.local.get({ [k]: null }).then((r) => r[k]), key);

async function markIncorrect(page) {
  await page.locator("#t " + MARK).click();
  await page.getByText("Mark as incorrect").click();
  await expect(page.locator("#t " + MARK)).toHaveCount(0);
}

test("keeps older training records", async ({ page }) => {
  const old = [1, 2, 3].map((n) => ({ _uid: n, _page: "earlier", tier: "corrected", label: "unit", span: "old " + n, ts: n }));
  const legacy = { _uid: 1, tier: "corrected", label: "unit", span: "no page id", ts: 9 };
  await loadMarkup(page, '<p id="t">5 miles</p>', {
    store: true, settings: { mgTraining: { corrected: [...old, legacy], seen: [], auto: [] } },
  });
  await markIncorrect(page);
  await expect.poll(async () => (await stored(page, "mgTraining")).corrected.length).toBe(5);
  await page.keyboard.press("Control+z");
  // The undone "not a conversion" goes; the restored conversion logs as auto.
  await expect.poll(async () => (await stored(page, "mgTraining")).corrected.map((r) => r.span))
    .toEqual(["old 1", "old 2", "old 3", "no page id"]);
});

test("keeps corrections made elsewhere since", async ({ page }) => {
  await loadMarkup(page, '<p id="t">5 miles</p>', { store: true, settings: {} });
  await markIncorrect(page);
  await expect.poll(async () => Object.keys(((await stored(page, "mgRules")) || { hosts: {} }).hosts)).toEqual([""]);
  // Another tab, on another site, that this page never hears about.
  await page.evaluate(async () => {
    const { mgRules } = await browser.storage.local.get({ mgRules: null });
    await browser.storage.local.set({ mgRules: { hosts: { ...mgRules.hosts, "other.com": { block: [{ surface: "x" }] } } } });
  });
  await page.keyboard.press("Control+z");
  await expect.poll(async () => Object.keys((await stored(page, "mgRules")).hosts)).toEqual(["other.com"]);
});
