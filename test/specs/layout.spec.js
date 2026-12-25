// Measuring text on screen after changing the page makes the browser lay the
// whole page out again, so everything in view is measured before any change.

const { test, expect } = require("@playwright/test");
const { loadMarkup, MARK } = require("../helpers");

test("measures every block before converting any", async ({ page }) => {
  await page.addInitScript(() => {
    window.__marksWhenMeasured = [];
    const measure = Range.prototype.getBoundingClientRect;
    Range.prototype.getBoundingClientRect = function () {
      window.__marksWhenMeasured.push(document.querySelectorAll(".mg-converted").length);
      return measure.call(this);
    };
  });
  await page.goto("about:blank");
  const card = "<div><span>$</span><span>10</span><span>99</span> <span>640 reviews</span></div><p>5 miles away</p>";
  await loadMarkup(page, card.repeat(8));
  await expect(page.locator(MARK)).toHaveCount(16);
  const marks = await page.evaluate(() => window.__marksWhenMeasured);
  expect(marks.length).toBeGreaterThan(8);
  expect(Math.max(...marks)).toBe(0);
});
