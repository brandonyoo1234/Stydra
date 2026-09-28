/**
 * /upgrade's own small links — the support address, Terms of Service and
 * Privacy Policy under each buy button — as a thumb meets them.
 *
 * Measured with headless Chrome on a production build at 390 and 320 wide
 * before this: the address answered on 27–28px of height, Terms and Privacy on
 * 15–16 (their bare text). Both phone platforms ask for 44. After: 47–48 and 45,
 * every other element on the page where it was, and the page the same height.
 *
 * The sums here are those boxes from the classes in app/upgrade/tap-sizes.ts:
 * the 15px a line of 12px text draws for an inline element, the padding the
 * class adds above and below it, and — for the address — `.tap`'s inset, read
 * out of globals.css by tests/tap-area.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { SUPPORT_EMAIL, TRUST_LINK } from "../app/upgrade/tap-sizes";
import { tapRegion } from "./tap-area";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** What an inline run of `text-xs` draws, measured in Chrome at 390 and 320 wide. */
const TEXT_XS_INLINE = 15;
const MIN = 44;

/** Tailwind's spacing step, with no `--spacing` override in globals.css. */
const STEP = 4;

/** The px one side of `py-*` adds, from a class list: `py-2.5` is 10, `py-[15px]` is 15. */
function paddingY(cls: string): number {
  const found = cls.split(/\s+/).filter((c) => /^py-/.test(c));
  assert.ok(found.length <= 1, `two vertical paddings on one link, and the sheet's order picks one: ${cls}`);
  if (found.length === 0) return 0;
  const v = found[0].slice(3);
  const px = /^\[(\d+(?:\.\d+)?)px\]$/.exec(v);
  if (px) return Number(px[1]);
  assert.match(v, /^\d+(\.\d+)?$/, `a padding this test cannot size: ${found[0]}`);
  return Number(v) * STEP;
}

test("the parser reads the paddings it is given", () => {
  assert.equal(paddingY("a py-2.5 b"), 10);
  assert.equal(paddingY("py-[15px]"), 15);
  assert.equal(paddingY("underline"), 0);
});

test("Terms of Service and Privacy Policy are 44px tall to a thumb", () => {
  const h = TEXT_XS_INLINE + 2 * paddingY(TRUST_LINK);
  assert.ok(h >= MIN, `Terms and Privacy answer on ${h}px, under ${MIN}`);
});

test("the support address is 44px tall to a thumb", () => {
  const box = TEXT_XS_INLINE + 2 * paddingY(SUPPORT_EMAIL);
  const { h } = tapRegion(SUPPORT_EMAIL, box, 164);
  assert.ok(h >= MIN, `the address answers on ${h}px, under ${MIN}`);
});

test("neither grows its box sideways, which would move the words beside it", () => {
  for (const cls of [TRUST_LINK, SUPPORT_EMAIL]) {
    const sideways = cls.split(/\s+/).filter((c) => /^(p|px|pl|pr|ps|pe|m|mx|ml|mr|ms|me|my|mt|mb)-/.test(c));
    assert.deepEqual(sideways, [], `${cls} pads or margins more than top and bottom`);
    assert.ok(!/\b(block|inline-block|inline-flex|flex)\b/.test(cls), `${cls} is no longer inline, so its padding opens the line`);
  }
});

test("the page draws those three links with these classes", () => {
  const page = withoutComments(src("app/upgrade/page.tsx"));
  assert.equal(page.split("className={TRUST_LINK}").length - 1, 2, "Terms and Privacy no longer both carry TRUST_LINK");
  assert.equal(page.split("className={SUPPORT_EMAIL}").length - 1, 1, "the support address no longer carries SUPPORT_EMAIL");
});
