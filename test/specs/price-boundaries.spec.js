// Where a price ends. Reading past its edge, into the cents set as a raised
// number or into the next number on the page, turns it into a different price.

const { test, expect } = require("@playwright/test");
const { loadMarkup, visibleText, MARK } = require("../helpers");

const cases = [
  ["raised cents", "$12<sup>99</sup> each", "$13 each"],
  ["raised cents after a space", "$19 <sup>99</sup> each", "$20 each"],
  ["cents in their own element", "<span>$</span><span>12</span><span>99</span>", "$13"],
  ["grouped dollars, raised cents", "$1,298<sup>99</sup>", "$1,300"],
  ["raised cents too far from the next dollar", "$12<sup>10</sup> each", "$1210 each"],
  ["a review count beside it", "<span>$19</span> <span>640 reviews</span>", "$20 640 reviews"],
  ["a count in the same text", "$12 640 sold", "$12 640 sold"],
  ["dollars split mid-number", "<span>$19</span><span>999</span>", "$19999"],
  ["space grouping behind a code", "1 299 EUR", "1 300 EUR"],
  ["space grouping, two groups", "COP 1 299 900", "COP 1 300 000"],
  ["millions", "$1.5 million", "$1.5 million"],
  ["billions", "$2.4 billion", "$2.4 billion"],
  ["a one-letter scale", "$3.5M raised", "$3.5M raised"],
  ["a range that shares the word", "$1.5-2 million", "$1.5-2 million"],
  ["a scale after a split amount", "<span>$<b>3.5</b></span>M", "$3.5M"],
  ["an ordinary price", "$1.99 each", "$2 each"],
  ["a price before a capital word", "$1.99 Masks", "$2 Masks"],
];

for (const [name, markup, expected] of cases) {
  test(name, async ({ page }) => {
    await loadMarkup(page, '<p id="t">' + markup + '</p><p id="ready">12 miles</p>');
    await expect(page.locator("#ready " + MARK)).toHaveCount(1);
    expect(await visibleText(page, "#t")).toBe(expected);
  });
}

test("undoing a raised-cents price gives the page back its markup", async ({ page }) => {
  await loadMarkup(page, '<p id="t">$12<sup>99</sup></p>');
  await page.locator("#t " + MARK).click();
  await page.getByText("Mark as incorrect").click();
  await expect(page.locator("#t sup")).toHaveText("99");
  expect(await visibleText(page, "#t")).toBe("$1299");
});
