# Changelog

Version-by-version history of Metric Glance. Newest entries are at the bottom.
Entries for shipped releases are headed with the exact version tag (`## vX.Y.Z`),
so the release workflow can pull that section verbatim as the GitHub release notes.
(The older `v1.x` headings below are internal feature milestones, separate from
the `0.x` release versioning.)

---

## Price rounding (v1.1, redefined in v1.4)

Prices are rounded UP to the next whole amount when they are within a cents threshold of it. The threshold (1 to 99 cents, set in Preferences) is how far a price may be nudged up:

- At 1¢, only prices ending in .99 round (so $1.99 becomes $2, $1,299.99 becomes $1,300).
- At 99¢ (the maximum), any price with cents rounds up ($2.01 becomes $3), but whole-dollar prices like $500.00 are left untouched.
- In general a price rounds up when its cents are at least (100 minus the threshold).

The dollar size of the price does not matter, only the cents. Recognizes $, €, £, ¥, US$, CA$, A$, NZ$, and HK$. Settings changes apply to pages on reload.

## Corrections and training data (v1.2)

The detector isn't perfect, and it's designed to learn from you. Two ways to correct it, both working on desktop and Firefox for Android:

- **Something was missed?** Select the text (long-press on mobile), then tap "Convert as unit" or "Round as price" in the small toolbar that appears.
- **Something is wrong?** Tap, click, or right-click a converted value and choose "Not a conversion" in the popover.

Every correction does two things: it changes behavior immediately (via local rules stored on your device, so the page updates and the choice sticks), and it's saved as a labeled example. In the settings page you can see how many corrections you've made and export them as JSON.

### Important: native right-click menus

Firefox for Android does not support the extension `contextMenus` API, so this uses an in-page selection toolbar and tap-popover instead of a native menu. On desktop, right-clicking a converted value opens the same popover, so the right-click behavior is preserved where the platform allows it.

## Platform-specific correction UI (v1.3)

The correction interactions now follow each platform's conventions, decided by feature-detecting the `contextMenus` API rather than sniffing the user agent.

**Adding a conversion the detector missed:**

- Desktop: select the text and right-click. The menu has two items, "Mark as a unit to convert to metric" and "Mark as a price that should be rounded."
- Mobile (Firefox Android, where native menus don't exist): select the text (long-press) and use the small in-page toolbar. The in-page toolbar is suppressed on desktop so it doesn't compete with the native menu.

**Removing a wrong conversion:** this lives on the underlined value itself, not in any menu.

- Desktop: hover the value. A panel shows the original and a "Mark as incorrect" button. A short (150ms) close delay bridges the gap between the word and the panel, with a relatedTarget guard, so the button stays reachable and doesn't flicker.
- Mobile: tap the value to toggle the same panel.

Both correction types still take effect immediately via local rules and are logged as exportable training examples, exactly as in v1.2.

## Correct conversions + disambiguation (v1.5)

Two fixes and a feature here.

Conversion correctness: an earlier bug applied some conversion factors twice (pounds, feet, fluid ounces, pints, quarts all came out wrong, e.g. 14 pounds showing 2.88 kg instead of 6.35 kg). The unit table was rebuilt on a single convention so every conversion is now applied exactly once. 14 pounds is 6.35 kg, 196 pounds is 88.9 kg.

Hover/tap panel detail: the panel now shows the original text, the conversion (e.g. "14 pounds → 6.35 kg"), and the rate used ("1 lb = 0.4536 kg"; for temperature, the formula). For prices it explains the round-up and the cents gap.

Disambiguation: units that are genuinely ambiguous carry interpretation options shown right in the panel. "pounds" can be weight (lb → kg), British money (£, left unconverted), or stone. "ounces" can be weight or US fluid ounces. Volumes that differ between US and imperial systems (gallon, quart, pint, fluid ounce) offer both. Picking one stores the choice for that exact phrase, re-renders immediately, and is logged as a labeled training example (label `interpretation:<id>`). When you mark a missed value for conversion, it now converts on the spot and opens the panel so you can immediately pick the right interpretation if needed.

## v1.6: split prices, tighter menus, richer training data

- Default round-up threshold is now 50¢.
- The "pounds" menu offers only weight (lb → kg) and money (£); the stone option was removed since "14 pounds" never means 14 stone.
- Prices split across multiple HTML elements now round. Many retailers (Amazon among them) render the visible price as separate symbol/whole/fraction elements with no literal decimal, keeping the only contiguous "$12.77" in a hidden screen-reader element. The extension now skips those hidden copies and rewrites the visible split price in place. This is heuristic: it acts on a compact wrapper that contains only a price (no words), so unusual markup may still be missed.

### What the training data records

Each correction is stored in `browser.storage.local` and exportable as JSON from the settings page. Every example now contains: the `label` (`"unit"`, `"price"`, `"not_a_conversion"`, or `"interpretation:<id>"`), the exact `span` text, the surrounding sentence `context`, the `span_start`/`span_end` character offsets within that context, the source `url` host, and a timestamp.
That is enough to fine-tune a token-classification encoder later: the context plus offsets convert directly into per-token BIO labels, the "not_a_conversion" rows are the negative examples, and the "interpretation" rows teach disambiguation. The main thing it does not capture is naturally-occurring true positives you never had to correct, so a real training run would mix this in with synthetic or auto-labeled data.

## v1.7: conversions across element boundaries (linked units)

The scanner no longer works one text node at a time. It now reads each block's inline content as a single run, so a value and its unit convert even when they're separated by an element boundary. The common case is a unit word that is a hyperlink (Wikipedia links "inches", "miles", etc.): `39.37 <a>inches</a>` previously stayed unconverted because "39.37" and "inches" were in different nodes; it now becomes 100 cm. This also fixes most table cells that were not converting for the same reason.

When a conversion replaces rich content (a link, bold, etc.):

- The converted value is shown with a dashed blue underline instead of the plain dotted one, signalling there was hidden formatting in the original.
- The hover/tap panel shows the original under "Original text:" in a code-style box that preserves the formatting and links exactly as they were.
- The converted value itself is plain text (the link is not carried over), but "Mark as incorrect" restores the original rich content, link included.

Known limitation: the comparison table that defines these units uses space-grouped digits ("0.960 7599") and prefixed unit names ("imp fl oz", "US fl oz") that are deliberately not parsed, both because that notation isn't standard running text and because auto-converting a table whose purpose is to define the units would be counterproductive.

## v1.8: surface-aware ambiguity + manual price on odd markup

The interpretation menu now appears only when the written form is genuinely ambiguous:

- "14 lb" / "14 lbs" convert to kg with no menu (the abbreviation is unambiguously weight).
- Spelled-out "14 pounds" shows the weight-vs-money choice.
- "8 oz" converts to grams with no menu (the fluid form is written "fl oz", which still offers US vs imperial).
- US-vs-imperial volume units (fl oz, gallon, pint, quart) still offer both, since that ambiguity exists for every spelling.

This is driven by matching the exact unit token: a variant can declare which surface forms it applies to (e.g. the £ reading applies only to "pound"/"pounds"), and the menu lists only the applicable ones.

Manual price on strange markup: selecting a price and choosing "Round as price" (mobile toolbar) or the right-click menu item (desktop) now replaces the entire selection with a single rounded integer, reading the value from the most reliable price in the selection (a contiguous copy if present). Note that the inline-run scanner already auto-converts most split prices that contain a literal decimal; the manual path is the fallback for markup the detector leaves alone. A price with no decimal and no hidden full copy (cents shown only as styling) remains genuinely unparseable.

## v1.9: original styling, cubic units, category menu

- The "Original text:" code box now renders in the page's own font, size, weight, colour and decorations, captured from the live element before extraction, so it looks like it did on the site. The box background flips between light and dark based on the text colour so the original stays readable. Links and inline formatting are still preserved.
- Cubic units convert: cubic inches (cu in / in³), cubic feet (cu ft / ft³), cubic yards (cu yd / yd³). These are placed ahead of the linear units so "ft³" reads as cubic feet, not feet. So "≈277.42 cu in" becomes ≈4.55 L.
- New "Convert selection to metric" menu, organised by category then specific unit, for telling the extension what an unrecognised value is. Right-click (desktop) gives Metric Glance > Convert selection to metric > Length / Weight / Volume / Area / Temperature / Speed > the specific unit. On mobile the in-page toolbar cascades the same way (Convert to metric… > category > unit, with Back). Picking a unit converts the selection on the spot and logs a `convert-as:<id>` training example. "Round selection as a price" remains alongside.

Note on getComputedStyle: the original-styling capture relies on the element being live when the conversion happens (it is), so styling is captured correctly even though the converted span is plain text.

## v0.45.1

Sharing your labeled examples is now controlled by Firefox's own "Share website content with extension developer" switch, found under Add-ons in the "Permissions and data" section. Previously that switch was shown but ignored: the extension decided whether to upload based only on its own in-page checkbox, so turning the Firefox switch off had no effect.

Now the Firefox permission is the single source of truth. Granting or revoking it is mirrored by the "Share data" checkbox in Preferences and on the welcome screen, and toggling either one keeps the other in step. Uploads never happen unless the permission is granted, and if the permission cannot be read the extension fails closed and shares nothing.

Local-only logging of your corrections is unchanged and stays independent of this switch. Nothing about it leaves your device.

Because the permission starts out ungranted, anyone who was already sharing will be asked to opt in once more before uploads resume.

## v0.45.2

Two fixes to the correction flow on mobile.

- **Selection toolbar no longer hides behind the native controls.** On Firefox for Android, the in-page "Convert to metric… / Round as price" toolbar was drawn just above the selection, exactly where Firefox places its own copy/search action bar, so the two overlapped. The toolbar is now a banner pinned to the bottom of the screen (clear of the native controls and the home indicator), with the buttons laid out in a row.
- **The unit picker always offers a starting set.** When you open the picker on a bare number with no surrounding unit text (for example selecting just "72"), the Suggestions section was empty. It now defaults to the most common choices: Treat as price, Inch, Foot, Mile, and Fahrenheit. Suggestions based on the selected text (and the foot/inch prime-mark hint) still take precedence when present.

No change to what data is collected or how conversions are calculated.

## v0.46.0

### Undo (Ctrl/Cmd+Z)

Any manual change you make to a page can now be taken back with Ctrl+Z (Cmd+Z on macOS). This covers converting a selection as a unit, rounding a selection as a price, switching an ambiguous value's interpretation, and marking a conversion as "not a conversion". Undo puts the page back the way it was, rolls the saved correction back so it does not silently re-apply, and shows a brief confirmation at the bottom of the screen. It stays out of the way while you are typing in a text field, where the browser's own undo runs instead.

Undo also keeps the training data honest: a conversion you make and then immediately take back leaves no labeled example behind, and undoing the removal of an auto-detected conversion restores it as a machine guess rather than promoting it to a user-authored label.

### Clearer conversions at a glance

- **Fewer, more faithful digits by default.** New installs now show up to 1 decimal place (was 2) and switch to a larger unit sooner, so converted values read more cleanly. If you have already set these in Preferences, your existing choices are kept.
- **No more misleading "round" values.** Unit selection now avoids coarse units that would distort a value once rounded. For example, 27 inches no longer shows as "1 m" (which is 46% high); it falls back to a finer unit such as centimeters so the number you see stays faithful to the original, even when that smaller unit is not among your enabled tiers.

### Mobile

The toolbar-button menu now fills the screen with larger, easier-to-tap controls on Firefox for Android, instead of rendering as a tiny desktop-sized panel.

No change to what is collected or how it is shared. (A new id is attached to locally logged examples so undo can find and remove them; it is local only and never uploaded.)

## v0.46.1

### New unit: airflow and liquid flow rates

Adds a new "Flow" category so common US/imperial flow-rate units are now detected on the page and available in the unit picker:

- **CFM** (cubic feet per minute), converted to m³/h. The usual rating for fans, HVAC and air compressors. Recognizes "CFM", "cubic feet per minute", "cu ft/min" and "ft³/min".
- **CFH** (cubic feet per hour), converted to m³/h. Natural-gas appliance flow.
- **GPM** (gallons per minute), converted to L/min, with US and imperial interpretations. Pump and plumbing flow.
- **GPH** (gallons per hour), converted to L/h, also US and imperial.

These are matched ahead of the plain "gallons" and "cubic feet" volume units, so "5 gallons per minute" reads as a flow rate rather than a bare volume. As with other ambiguous units, hovering a GPM/GPH value lets you switch between the US and imperial reading.

No change to what data is collected or how it is shared.

## v0.47.0

### Charm prices round to the next ten

Whole prices ending in 9 now round up to the next multiple of 10, so $19 shows as $20 and $199 as $200. The rule runs after the existing cents rounding and looks at the value that would actually be displayed: $18.99 first rounds to $19 by the cents rule, which still ends in 9, so it shows as $20. The exact original price stays one hover or tap away, as always.

Three new controls in Preferences, under Price rounding (the live example line reflects all of them):

- **Round to the next ten** turns the rule on or off. On by default.
- **When the last digit is** picks the digit that triggers it (1 to 9, default 9).
- **Only for prices of at least** sets a minimum, default $19, below which prices keep their last digit, so small prices like $9 are left alone. The minimum is compared against the displayed whole value ($18.99 counts as $19). Set it to 0 to round small prices too.

Also fixed: the unit picker's "Treat as price" row now previews the true rounded value instead of always assuming the next whole dollar.

No change to what data is collected or how it is shared.

## v0.47.1

### Maintenance

Routine upkeep release to keep the add-on current on its listing. The
development tooling (the collect/ backend and train/ pipeline) was refreshed
to recent dependency versions, each at least a week old, and the extension
version was bumped. The extension's behavior is unchanged, and there is no
change to what data is collected or how it is shared.

## v0.47.2

### Maintenance

Routine upkeep release to keep the add-on current on its listing. The
development tooling (the collect/ backend and train/ pipeline) was refreshed
to recent dependency versions, each at least a week old, and the extension
version was bumped. The extension's behavior is unchanged, and there is no
change to what data is collected or how it is shared.

## v0.47.3

### Smart Picker

The `open-picker` keyboard shortcut now does two jobs depending on whether
you have text selected: with a selection, it opens the unit picker for it
(as before); with nothing selected, it now falls into "mark a missed unit"
mode instead of doing nothing. This dual behavior is named "Smart Picker"
throughout the UI.

- The extension's Preferences page has a new "Smart Picker" section (first
  in the list) explaining the behavior, with an info icon, and showing the
  live keyboard shortcut.
- You can rebind the shortcut directly from Preferences ("Change shortcut",
  captures the next key combination you press) or reset it to the default
  (`Ctrl+Alt+M` / `Cmd+Alt+M` on Mac), without leaving the extension.
- The toolbar popup menu now explains what each option does ("Don't run on
  this site", "Mark a missed unit") and shows the current shortcut next to
  "Mark a missed unit".

### Fixes

- Distances and other values written with a bare `mi` (no period, e.g.
  "5 mi") were not recognized as miles; only `mile`, `miles`, or `mi.` were.
  Fixed to match `ft`/`yd`'s existing bare-abbreviation handling.
- Picking a missed unit inside a disabled control (e.g. a disabled `<button>`
  on a page, common in "select one of these options" UIs) silently did
  nothing, because disabled form controls never dispatch a `click` event.
  Pick mode now listens on `mousedown` instead, which still fires on
  disabled elements.

**Full Changelog**: https://github.com/ja-ortiz-uniandes/metric-glance/compare/v0.47.1...v0.47.3

## v0.47.4

A batch of correctness fixes from a targeted bug hunt across the detection engine, the price/unit correction flows, and the training-data logging, plus manual verification that turned up a couple more.

### Detection

- A dimension list like "5 x 3 in" could match starting mid-word (e.g. inside "Gen5") because its regex, unlike the main unit regex, had no word-boundary guard, and it didn't understand comma-grouped thousands, so "1,500 x 2 in" was matched as "500 x 2 in" with the "1," silently dropped.
- A decimal number immediately followed by an unrelated number (e.g. "5.5 12 oz") was parsed as a single corrupted value (5.512) instead of leaving the unrelated number alone.
- "oz"/"ounce" is genuinely ambiguous between weight and US/imperial fluid ounces (a "tumbler holds 12 oz" is clearly volume), but the hover panel's alternate-unit suggestions for it only ever offered ounce vs. troy ounce, never the fluid readings. They're now offered together.

### Corrections and training data

- The unit picker's "Treat as price" option, which is supposed to respect the rounding-gap threshold and leave a price alone when the gap is too large, always rounded to a whole number regardless, dropping the cents even when its own preview said it wouldn't.
- Picking an alternate unit or interpretation for a value the detector already got right (its first hand correction) wasn't registered for later retraction, so marking that same value "not a conversion" afterward logged a contradictory negative example instead of taking back the earlier one.
- Occurrences with a persisted forced unit or price (from an earlier correction) could be re-logged as fresh, unlabeled "auto" examples on later page loads, mislabeling a confirmed correction as an unreviewed guess.
- Several actions that capture the surrounding page text for a training example (convert-as, mark-incorrect, treat-as-price, seen-tier logging) could pick up the extension's own still-open toolbar, panel, or picker text if it happened to be a DOM sibling at that moment, polluting the logged context with UI copy instead of page content.
- Deleting uploaded records and appending a new local correction could race across the background uploader and a content script: if both landed back to back, one write could silently overwrite the other. Both sides now bump a revision counter and retry if a conflicting write is detected, instead of blindly overwriting.

### Other

- Smart Picker's phrase-picking click handler listened on `mousedown` (needed so it also works on disabled controls) but only canceled that event, so a link or button under the pointer still followed through on the subsequent `click` and navigated away or activated before the picker UI could be used. It now also cancels the paired `click`.
- The toolbar badge showing whether the extension is off for the current site wasn't refreshed when the background page reloaded (extension update, browser restart) unless the tab was later switched or navigated.
- The Smart Picker shortcut recorder in Preferences accepted a bare Shift-only combination even though Firefox requires Ctrl or Alt (or Cmd/Ctrl on Mac), surfacing a raw browser error instead of the intended "Include Ctrl or Alt" message.

No change to what data is collected or how it is shared.

**Full Changelog**: https://github.com/ja-ortiz-uniandes/metric-glance/compare/v0.47.3...v0.47.4

## v0.48.0

Price rounding is no longer tied to the dollar. It now rounds in whatever unit a price is actually quoted in, which is what makes Colombian peso prices come out right: COL $ 149.916 becomes COL $ 150.000, instead of being nudged by a few pesos or left alone.

### Rounding units

- Rounding happens in a unit you can set: 1 for a dollar, 1.000 for a peso, where a single peso is not a meaningful amount. The existing cents threshold and next-ten rule are read in hundredths of that unit, so one setting still covers every currency.
- The unit is worked out per price: an explicit mark on the price first (COL$ and COP are quoted in thousands, US$ is not, so a dollar price on a Colombian site still rounds in ones), then a page that says it prices in such a currency (priceCurrency data, a .co address, an es-CO page language), then the size of the number, then the default.
- New in Preferences: a default rounding unit, and a list of "prices at or above X round to the nearest Y" rules, shipping with one rule (at or above 10.000, round to the nearest 1.000).
- Worth knowing: with a unit of 1.000 the default 60 threshold means "within 600 of the next thousand", so on a site where that rule applies a price of 10.500 rounds to 11.000. Raise the threshold in the rule, or lower the cents setting, if that is not what you want.
- Hover a rounded price to set the unit for the whole site, with a preview of what each choice does, or use the same menu in the Smart Picker under "Treat as price". Ctrl+Z undoes the change.

### Reading prices

- Thousands and decimal separators are read off the price itself rather than assumed: a three-digit tail after a dot, comma or space is grouping, because no price has three-digit cents. So 149.916 is a hundred and fifty thousand, while 149,99 and 1.234,56 keep their fractions.
- The rounded value is written back with that same separator, and keeps the page's own spacing around the currency mark, so COL$ 42.750 becomes COL$ 43.000 rather than COL$43.000.
- A currency code written in front of or behind the amount ("COP 149.916", "149.916 COP") is now recognized as a price.

No change to what data is collected or how it is shared. A rounding unit you pick is recorded in the field that already stored which unit you picked for a conversion.

**Full Changelog**: https://github.com/ja-ortiz-uniandes/metric-glance/compare/v0.47.4...v0.48.0

## v0.48.1

Fixes found on one real shopping page: converted values could lose the spacing around them, size swatches written the way retailers write them were never converted at all, the Smart Picker could not pick text sitting behind an invisible click target, and converted lengths carried a decimal that made them wider than the text they replaced.

### Rounding respects the page around it

- A price split across several elements (a currency symbol, the dollars and the cents in separate spans, the way large retailers build them) was rewritten by replacing everything inside the element that held it. Any spacing that element carried went with it, so "Now $12.77 each" could come back as "Now$13each". Only the price's own characters are replaced now, and whatever sits around it, spaces, punctuation or markup, is left exactly as the page wrote it.

### Sizes written with an axis letter

- Retail listings put the axis straight after the unit mark: 36"W x 18"H, or 36"L x 18"W x 4"D for a three-axis size. The letter made the value fail a word-boundary check, so nothing on those size buttons ever converted. They now read 91 cm W x 46 cm H, keeping the axis letter, which is the page's own text and not ours to remove. Lowercase (48"w x 24"h) works too.

### Spacing that survives the page's layout

- On a control laid out with flex or grid, an ordinary space next to a converted value renders at zero width. Such a container generates no box at all for a text node made only of whitespace, and trims the edge whitespace off the text either side of it, so both the page's spacing and ours disappeared: a size swatch read "61 cmW x30 cmH". Where the layout works that way, the value is now set off with a no-break space, which is not collapsible whitespace and does render. Ordinary text still gets a plain space, so a line can go on wrapping between a value and the word after it.

### Shorter values

- A converted length no longer carries a decimal once it reaches two integer digits, where the tenth is worth under a percent: 91.44 cm reads "91 cm" and 30.48 cm reads "30 cm". This matters where the text has to fit in the space the original occupied, such as a size button barely wider than its label. Smaller values keep the decimal, since that is where it carries the value: 5 lb is still 2.3 kg, and 48" is still 1.2 m.
- Which metric unit gets chosen is unchanged; only the number of decimals printed is. The hover panel still lists the other scales at full precision.

### Smart Picker reaches text behind a click target

- Controls are often covered by an invisible layer that takes every click: a transparent submit input stretched over a whole button, or a link sized to the full box. Pointing at one resolved to that layer, which holds no text of its own, so a box that plainly showed text offered nothing to pick. The picker now climbs out of the layer to the element that actually holds the text, so anywhere on a box that shows text picks that text.

### For maintainers

- New Playwright test suite in `test/`, run by a new `ci.yml` workflow on every push to main and every pull request. It injects the content script into fixture pages built from the markup that actually broke, which is possible because the script falls back to default settings when no extension API is present. It covers detection, DOM rewriting, price rounding and the Smart Picker, in a real engine with real layout, since the picker is built on hit-testing that a fake DOM cannot provide. The manifest, the background page and the uploader are still verified by hand in Firefox. See `test/README.md`.
- Each of the fixes above was confirmed to be covered by reverting it and watching the suite fail.
- The spacing tests assert on rendered geometry rather than on text, because that is the only thing that catches this class of bug: the space was present in the DOM the whole time and simply occupied no width.

No change to what data is collected or how it is shared.

**Full Changelog**: https://github.com/ja-ortiz-uniandes/metric-glance/compare/v0.48.0...v0.48.1

## v0.48.2

### Maintenance

Routine upkeep release to keep the add-on current on its listing. The
development tooling (the collect/ backend and train/ pipeline) was refreshed
to recent dependency versions, each at least a week old, and the extension
version was bumped. The extension's behavior is unchanged, and there is no
change to what data is collected or how it is shared.

## v0.48.3

### Maintenance

Routine upkeep release to keep the add-on current on its listing. The
development tooling (the collect/ backend and train/ pipeline) was refreshed
to recent dependency versions, each at least a week old, and the extension
version was bumped. The extension's behavior is unchanged, and there is no
change to what data is collected or how it is shared.

## v0.49.0

A large round of fixes from a full review of the project. Numbers and prices that used to be misread now come out right, corrections stay where you put them, and training examples are no longer lost on the way to storage or to the server.

### Reading numbers

- Fractions and leading decimal points are read as such: 3/4 inch is 1.9 cm, 1-1/2 inch is 3.8 cm, .5 inch is 1.3 cm, and 8 1/2 x 11 inches converts as a pair. Before, only the last digits were converted ("3/ 10 cm").
- Both ends of a range convert: 5-10 miles is 8-16 km, and 20-30°F is -6.7 to -1.1 °C.
- A temperature written with a typographic minus sign keeps its sign: −40 °F is -40 °C.
- Closing quotes and the minutes and seconds of an angle are no longer taken for inches and feet, so "I am 25" stays as written.
- Square yards convert as an area, and a unit followed by ² is never treated as a length.

### Choice of unit

- An accurate unit now wins over a short one. 13 acres and 35 acres both used to read "0.1 km²"; they are now 5.3 ha and 14 ha.
- Large areas can use hectares, large weights use tonnes, and distances stop at kilometres instead of moving on to megametres.
- When dots group the thousands, decimals are written with a comma, so 4.828 can only mean four thousand.

### Prices

- Raised or separate cents are read as cents: $12 with a small 99 beside it is $12.99, not $1299.
- A price no longer absorbs the next number on the page ("$19" beside "640 reviews"). Where there is no telling whether two numbers belong together, as in "$12 640 sold", both are left alone.
- Amounts such as "$1.5 million" and "$3.5M" are left as written instead of being rounded to the next whole number.

### Corrections

- A value marked as incorrect stays that way next to other conversions, under a heading, and after a reload.
- "Convert as" now lasts for units that are only in the picker, such as cups, knots and psi, and reads fractions and ranges the way automatic conversion does.
- The panel describes a height such as 5'10" as one length.
- Undo takes back one change only. It could also remove older training examples, and corrections made on other sites since.

### The page itself

- Text inside SVG charts and drawings is left alone. Converting it made the label disappear.
- Converting a value no longer changes the styling of the text around it.

### Training data and background work

- Examples saved by several tabs at once no longer overwrite each other.
- Uploads of text in scripts such as Japanese no longer get stuck for being too large. Near the daily limit, the add-on sends what still fits and keeps the rest, instead of losing it.
- The hourly upload and the daily privacy policy check run on schedule. They were running about once a minute while the browser was in use.
- The switches on the welcome page work from the keyboard, including the one for sharing data.

### Privacy policy

- The policy text was corrected, so you will see a notice that it changed. It now says that the random install ID is created at the first upload rather than at install, and that records already sent stay on the server, stored with that ID, until they are deleted. What is collected and how it is used has not changed.

### For maintainers

- `mg-training-store.js` is now the only writer of the training data. See "Gotchas" in `CLAUDE.md`.
- The test suite grew from 28 to 130 tests and now covers undo, corrections, the training store, the uploader and the Worker.
- `web-ext` is pinned in the release and maintenance workflows.

**Full Changelog**: https://github.com/ja-ortiz-uniandes/metric-glance/compare/v0.48.3...v0.49.0

## v0.49.1

The add-on now does less work on the pages you visit. What gets converted, and what data is collected, has not changed.

### Faster pages

- Pages full of prices convert faster. v0.49.0 had made them slower: it checked where digits sit on screen after every change to the page, which made the browser lay the page out again each time. All the checks now come first. On a test page with 1,600 conversions done at once, the work went from 363 ms to 184 ms (269 ms in v0.48.3). For the first screen of that page it went from 42 ms to 32 ms, against 20 ms in v0.48.3.
- Pages with deeply nested content are scanned in about 60% of the time, because each element is checked once instead of once for everything inside it.

### Saving training examples

- Saving an example no longer rewrites all the others. With 12,000 examples stored, saving one more took over half a second and could freeze open pages for about a tenth of a second. It now takes a few milliseconds.
- Examples you already have are moved to the new format the first time the add-on needs them. The original is only deleted once the copy has been checked, and an interrupted move starts over without losing or doubling anything.
- If you go back to an older version, it will not see the examples that were moved. They are still stored, and show up again when you update.

### Prices

- Undoing a price whose dollars and cents are separate pieces now gives back its original formatting in every layout. Inside some nested layouts it came back as plain text.

### For maintainers

- `mg-training-store.js` is now the only code that reads the training examples as well as the only one that writes them. See "Gotchas" in `CLAUDE.md`.
- New tests cover the move to the new format, interrupted at each step, the training-data section of the settings page, and the order of measuring and changing a page.

**Full Changelog**: https://github.com/ja-ortiz-uniandes/metric-glance/compare/v0.49.0...v0.49.1

## v0.49.2

### Maintenance

Routine upkeep release to keep the add-on current on its listing. The
development tooling (the collect/ backend and train/ pipeline) was refreshed
to recent dependency versions, each at least a week old, and the extension
version was bumped. The extension's behavior is unchanged, and there is no
change to what data is collected or how it is shared.
