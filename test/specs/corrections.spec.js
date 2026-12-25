// Corrections by hand: they stay put, they survive a reload, and they read the
// number the way the detector does.

const { test, expect } = require("@playwright/test");
const { loadMarkup, sendToContentScript, visibleText, MARK } = require("../helpers");

const stub = { store: true, settings: {} };
const rulesOf = (page) => page.evaluate(() => browser.storage.local.get({ mgRules: null }).then((r) => r.mgRules));

// Load the same page again with the rules the first visit saved.
async function reload(page, body) {
  await expect.poll(async () => !!(await rulesOf(page))).toBe(true);
  const mgRules = await rulesOf(page);
  await loadMarkup(page, body, { store: true, settings: { mgRules } });
  await expect(page.locator("#ready " + MARK)).toHaveCount(1);
}
async function markIncorrect(page, text) {
  await page.locator(MARK, { hasText: text }).click();
  await page.getByText("Mark as incorrect").click();
}
async function convertAs(page, selector, unitId) {
  await page.locator(selector).evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  });
  await sendToContentScript(page, { type: "mg-convert-as", unitId });
}
const READY = '<p id="ready">12 miles</p>';

for (const [name, body, mark, expected] of [
  ["beside another conversion", '<p id="t">It is 6 feet 5 inches</p>', "13 cm", "It is 1.8 m 5 inches"],
  ["under a heading in the same block", '<div id="t"><h3>Size</h3> 5 inches</div>', "13 cm", "Size 5 inches"],
  ["before another conversion", '<p id="t">between 3 inches and then 5 pounds</p>', "7.6 cm", "between 3 inches and then 2.3 kg"],
  ["inside a link", '<p id="t">about <a href="#"><b>5</b> pounds</a> of it</p>', "2.3 kg", "about 5 pounds of it"],
]) {
  test("not a conversion, " + name, async ({ page }) => {
    await loadMarkup(page, body + READY, stub);
    await markIncorrect(page, mark);
    // Past the observer's delay, so a value converting again would show.
    await page.waitForTimeout(700);
    expect(await visibleText(page, "#t")).toBe(expected);
    await reload(page, body + READY);
    expect(await visibleText(page, "#t")).toBe(expected);
  });
}

test("a correction does not spread to the same value elsewhere", async ({ page }) => {
  await loadMarkup(page, '<p id="t">one 5 miles</p><p id="u">two 5 miles</p>' + READY, stub);
  await page.locator("#t " + MARK).click();
  await page.getByText("Mark as incorrect").click();
  await page.waitForTimeout(700);
  expect(await visibleText(page, "#t")).toBe("one 5 miles");
  expect(await visibleText(page, "#u")).toBe("two 8 km");
});

for (const [text, unitId, expected] of [
  ["1/2 cup", "cup", "118 mL"],
  ["2 cups", "cup", "473 mL"],
  ["12 knots", "knot", "22 km/h"],
  ["30 psi", "psi", "207 kPa"],
  ["1500 nmi to 2000 nmi", "nmi", "2,778 km to 3,704 km"],
  ["2 to 3 cups", "cup", "473 mL to 710 mL"],
]) {
  test(text + " as " + unitId + ", also after a reload", async ({ page }) => {
    const body = '<p>about <span id="t">' + text + "</span> or so</p>" + READY;
    await loadMarkup(page, body, stub);
    await expect(page.locator("#ready " + MARK)).toHaveCount(1);
    await convertAs(page, "#t", unitId);
    await expect.poll(() => visibleText(page, "p >> nth=0")).toBe("about " + expected + " or so");
    await reload(page, body);
    expect(await visibleText(page, "p >> nth=0")).toBe("about " + expected + " or so");
  });
}

test("switching the kind of gallon keeps the fraction", async ({ page }) => {
  await loadMarkup(page, '<p id="t">5 1/2 gallons</p>', stub);
  await expect(page.locator("#t " + MARK)).toHaveText("21 L");
  await page.locator("#t " + MARK).click();
  await page.locator(".mg-pop-opt", { hasText: "mperial" }).click();
  await expect(page.locator("#t " + MARK)).toHaveText("25 L");
});

test("the panel describes a height as a whole", async ({ page }) => {
  await loadMarkup(page, '<p id="t">He is 5\'10"</p>', stub);
  await page.locator("#t " + MARK).click();
  await expect(page.locator(".mg-popover")).toContainText("177.8 cm");
  await expect(page.locator(".mg-popover")).not.toContainText("127 mm");
});

test("the page's own markup keeps its styling", async ({ page }) => {
  await loadMarkup(page, '<p id="t"><a id="other" href="#">a link</a> and <b>5</b> pounds</p>', stub);
  await expect(page.locator("#t " + MARK)).toHaveCount(1);
  expect(await page.locator("#other").getAttribute("style")).toBeNull();
  await page.locator("#t " + MARK).click();
  // The panel's copy still looks like the page did.
  expect(await page.locator(".mg-pop-codebox b").evaluate((b) => b.style.fontWeight)).toBe("700");
  await page.getByText("Mark as incorrect").click();
  expect(await page.locator("#t").innerHTML()).toBe('<a id="other" href="#">a link</a> and <b>5</b> pounds');
});
