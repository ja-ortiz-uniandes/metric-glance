// How numbers are read, and which unit they come out in. One line of text per
// case: what the page says, and what a reader should see afterwards.

const { test, expect } = require("@playwright/test");
const { loadMarkup, visibleText, MARK } = require("../helpers");

// Every page also holds one sure conversion, so a case that expects no change
// still has something to wait for.
async function shows(page, markup, expected) {
  await loadMarkup(page, '<p id="t">' + markup + '</p><p id="ready">12 miles</p>');
  await expect(page.locator("#ready " + MARK)).toHaveCount(1);
  expect(await visibleText(page, "#t")).toBe(expected);
}
function cases(list) {
  for (const [markup, expected] of list) {
    test(markup + "  gives  " + expected, async ({ page }) => shows(page, markup, expected));
  }
}

test.describe("fractions and leading decimals", () => {
  cases([
    ["a 3/4 inch pipe", "a 1.9 cm pipe"],
    ["a 1/2 inch pipe", "a 1.3 cm pipe"],
    ["a 1-1/2 inch pipe", "a 3.8 cm pipe"],
    ["a 1 1/2 inch pipe", "a 3.8 cm pipe"],
    ["5 and 1/2 inches", "14 cm"],
    ["\u00BD inch", "1.3 cm"],
    ["5\u00BD inches", "14 cm"],
    [".5 inch", "1.3 cm"],
    [".25 inch", "6.3 mm"],
    [".5 oz", "14 g"],
    ["8 1/2 x 11 inches", "22 \u00D7 28 cm"],
    ["8.5 x 11 inches", "22 \u00D7 28 cm"],
    ["wait...5 miles", "wait...8 km"],
    // A slash that is not a fraction, and the tail of a longer number.
    ["open 24/7 miles away", "open 24/7 miles away"],
    ["part 1.2.3 inches", "part 1.2.3 inches"],
    ["$5/10 lb", "$5/ 4.5 kg"],
  ]);
});

test.describe("negative temperatures", () => {
  cases([
    ["\u221240 \u00B0F", "-40 \u00B0C"],
    ["\u201310 \u00B0F", "-23.3 \u00B0C"],
    ["-40 \u00B0F", "-40 \u00B0C"],
    ["\u22125 miles", "\u2212 8 km"],
  ]);
});

test.describe("ranges", () => {
  cases([
    ["5-10 miles", "8-16 km"],
    ["5\u201310 miles", "8\u201316 km"],
    ["5 to 10 miles", "8 to 16 km"],
    ["1 or 2 inches", "2.5 or 5.1 cm"],
    ["between 5 and 10 miles", "between 8 and 16 km"],
    ["20-30\u00B0F", "-6.7 to -1.1 \u00B0C"],
    ["20 \u201330 \u00B0F", "-6.7 to -1.1 \u00B0C"],
    ["60\u00B0-70\u00B0F", "15.6-21.1 \u00B0C"],
    ["1/4-1/2 inch", "6.3 mm - 1.3 cm"],
    ["10 to 5 miles", "16 to 8 km"],
    // Not ranges: only the number next to the unit is a measurement.
    ["in 2019 to 5 feet", "in 2019 to 1.5 m"],
    ["item 555-123-10 feet", "item 555-123- 3 m"],
    ["rooms 4 and 10 feet", "rooms 4 and 3 m"],
  ]);
});

test.describe("choice of unit", () => {
  cases([
    ["13 acres", "5.3 ha"],
    ["35 acres", "14 ha"],
    ["1 acre", "4,047 m\u00B2"],
    ["600,000 sq ft", "5.6 ha"],
    ["640 acres", "2.6 km\u00B2"],
    ["1,000 miles", "1,609 km"],
    ["3,000 miles", "4,828 km"],
    ["3,000 lb", "1.4 t"],
    ["150 lb", "68 kg"],
  ]);
});

test.describe("quote marks and angles", () => {
  cases([
    ['He said "I am 25" today', 'He said "I am 25" today'],
    ["'Apollo 13' flew", "'Apollo 13' flew"],
    ['"pages 5-10" of it', '"pages 5-10" of it'],
    ["40\u00B0 26' 46\" N", "40\u00B0 26' 46\" N"],
    ['a 25" screen', "a 64 cm screen"],
    ['"it is 25" wide"', '"it is 64 cm wide"'],
    ["it's 6' tall", "it's 1.8 m tall"],
    ["he is 5'10\"", "he is 1.8 m"],
  ]);
});

test.describe("square units", () => {
  cases([
    ["10 yd\u00B2", "8.4 m\u00B2"],
    ["10 yd<sup>2</sup>", "8.4 m\u00B2"],
    ["10 square yards", "8.4 m\u00B2"],
    ["10 yards", "9.1 m"],
    ["10 miles\u00B2", "10 miles\u00B2"],
  ]);
});

test.describe("numbers in neighbouring elements", () => {
  cases([
    ["<span>2</span><span>10 lb</span>", "210 lb"], // touching: no telling, so left alone
    ["<span>10</span> <span>lb</span>", "4.5 kg"],
  ]);
});

test("reads neighbouring numbers apart when the page shows them apart", async ({ page }) => {
  await loadMarkup(page, '<p id="t"><span>2</span><span style="margin-left:20px">10 lb</span></p>');
  await expect(page.locator("#t " + MARK)).toHaveText("4.5 kg");
});

test("uses a decimal comma when dots group the thousands", async ({ page }) => {
  await loadMarkup(page, '<p id="a">3000 mph</p><p id="b">5 miles and 5 lb</p><p id="c">60 \u00B0F</p>',
    { settings: { thousandsSeparator: "." } });
  await expect(page.locator("#a " + MARK)).toHaveText("4.828 km/h");
  expect(await visibleText(page, "#b")).toBe("8 km and 2,3 kg");
  expect(await visibleText(page, "#c")).toBe("15,6 \u00B0C");
  await page.locator("#a " + MARK).click();
  await expect(page.locator(".mg-popover")).toContainText("1 mph = 1.609");
});

test("leaves text inside a drawing alone", async ({ page }) => {
  await loadMarkup(page, '<svg width="300" height="60"><text id="t" x="5" y="30">10 miles</text></svg><p id="ready">10 miles</p>');
  await expect(page.locator("#ready " + MARK)).toHaveCount(1);
  await expect(page.locator("#t " + MARK)).toHaveCount(0);
  expect(await page.locator("#t").evaluate((t) => t.getComputedTextLength())).toBeGreaterThan(20);
});
