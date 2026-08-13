/**
 * The reminders switch that says "on" when nothing read the preference.
 *
 * `remindersEnabled` starts at `true`, which is right — reminders are opt-out,
 * so an account with no profile row yet gets them. It stops being right the
 * moment the profile read fails. `readProfile` errors, the page sets
 * `loadFailed`, returns early, and every setter below it is skipped; the switch
 * keeps the default and draws itself filled and knob-right, with
 * `aria-checked="true"` for anyone listening rather than looking.
 *
 * A student who opted out last month opens settings during an outage and is
 * told the emails are back on. The other direction is worse, because the switch
 * is live: the position they were shown is the one they'll press away from, and
 * `toggleReminders` writes `!remindersEnabled` — so pressing a switch that was
 * lying writes the lie's opposite over a preference nobody read.
 *
 * The plan badge three sections down already has this exactly right, and says
 * why in its own comment: "saying nothing beats telling a subscriber they're on
 * Free next to a button that charges them". A control is a claim. This one is a
 * claim about email, made by a page that failed to read the answer.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const SETTINGS = withoutComments(src("app/settings/page.tsx"));

test("the switch is not drawn over a read that failed", () => {
  const start = SETTINGS.indexOf('t("settings.studyReminders")');
  assert.notEqual(start, -1, "the notifications section moved or vanished");
  const section = SETTINGS.slice(start, SETTINGS.indexOf('t("settings.subscription")'));

  assert.match(section, /\{loadFailed \? \(/,
    "the reminders control no longer asks whether the preference was read");
  // In place of the switch, not merely above it: the banner at the top of the
  // page is already there and the student has already seen it by the time they
  // reach this row. What matters is that this row stops answering.
  const branch = section.indexOf("{loadFailed ? (");
  const control = section.indexOf('role="switch"');
  assert.ok(control > branch, "the switch is drawn before the branch that was meant to withhold it");
  assert.match(section.slice(branch, control), /t\("common\.loadFailed"\)/,
    "the failed branch says nothing at all where the switch used to be");
});

test("what the switch announces is what the switch draws", () => {
  // The unit is about what this control claims, and a screen reader hears only
  // `aria-checked`. Negated there, it would be a switch that looks on and
  // announces off — the same lie as the one this file exists to stop, told to
  // half the students instead of all of them.
  const start = SETTINGS.indexOf('role="switch"');
  assert.notEqual(start, -1, "the reminders switch is no longer a switch");
  const control = SETTINGS.slice(start, SETTINGS.indexOf("</button>", start));
  const flags = [...control.matchAll(/(?:aria-checked=|background: |transform: )\{?(!?)remindersEnabled/g)];
  assert.equal(flags.length, 4, `${flags.length} of the switch's four faces read the preference`);
  assert.deepEqual(
    flags.map((m) => m[1]),
    ["", "", "", ""],
    "the switch announces one state and paints another",
  );
});

test("the default is still on, because that is what the emails do", () => {
  // The fix is about an unknown answer, not about the known one. Reminders are
  // opt-out — an account with no profile row gets them — so flipping this
  // default to `false` would show a student "off" while the emails arrive,
  // which is the failure `toggleReminders` already has a comment about.
  assert.match(SETTINGS, /const \[remindersEnabled, setRemindersEnabled\] = useState\(true\);/);
  assert.match(SETTINGS, /setRemindersEnabled\(profile\.reminders_enabled !== false\);/);
});

test("the failed read still leaves the page early", () => {
  // The whole premise: on `profileError` nothing below runs, so every field on
  // this screen is showing its initial value rather than the account's.
  const load = SETTINGS.slice(SETTINGS.indexOf("if (profileError) {"), SETTINGS.indexOf("setLoadFailed(false);"));
  assert.match(load, /setLoadFailed\(true\);\s*\n\s*setLoading\(false\);\s*\n\s*return;/,
    "the failed profile read no longer stops the loader");
});

test("nothing else in the app announces a state it may not have read", () => {
  // One switch in the whole app, and it is this one. A second would arrive with
  // the same shape — a boolean defaulted in `useState`, filled in by a read that
  // can fail — and this is the test it has to walk past.
  const switches = sources().filter(([, body]) => /role="switch"/.test(withoutComments(body)));
  assert.deepEqual(
    switches.map(([path]) => path),
    ["app/settings/page.tsx"],
    "a new switch has appeared; check it isn't drawn over a read that failed",
  );
});
