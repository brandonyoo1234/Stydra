/**
 * The duplicate profiles row, still reachable from the screen everybody uses.
 *
 * Tasks #44 and #54 went and removed every hand-rolled "select, then insert if
 * nothing came back" in the app, because a second `profiles` row is not
 * cosmetic: reads use `.single()`, and PostgREST answers PGRST116 for "more
 * than one row" exactly as it does for "no rows", so the second row makes the
 * plan read as free and nothing logs an error. `updateOrInsert` closes most of
 * the window and `db/profiles-unique.sql` closes the rest — that index has
 * since been deployed, and it closes the window on the database it was run
 * against rather than in this source, which /onboarding could still open by
 * itself.
 *
 * Its guard was `saving`, which is React state and reads false for a frame
 * after the first call. Worse, the guard was on the button only: the Enter
 * handler called `saveUsername()` directly, and a held Enter key auto-repeats
 * about thirty times a second. Every one of those calls that finds no profile
 * row inserts one. `openDemoPack` had the same shape with a milder outcome —
 * two identical demo packs in a brand-new library.
 *
 * The username rules moved to lib/username.ts on the way past. /onboarding and
 * /settings each carried their own copy of the same min/max/charset ladder,
 * and the copies had already drifted: only one input had `maxLength`, and only
 * one said anything when the field was blank — /settings' Save button matched
 * `if (!name) return;` and did nothing, silently.
 *
 * There was a third copy. /profile renames too, and it never adopted any of
 * this: it saved `newUsername.trim()` with no case folding, no charset check,
 * no length cap and no availability check. Case folding is the one that bites
 * hardest, because `isUsernameTaken` looks a name up with `.eq()` — so the
 * "Brandon" a phone's keyboard offers here is a different person from the
 * "brandon" the other two screens write, invisible to friend search and free
 * to collide on the unique index as somebody else. Every test below that used
 * to say "both screens" now says all three, which is why it caught this one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkUsername,
  normalizeUsername,
  USERNAME_MIN,
  USERNAME_MAX,
  USERNAME_ERRORS,
} from "../lib/username";
import { singleFlight } from "../lib/single-flight";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

function read(rel: string): string {
  return withoutComments(readFileSync(join(ROOT, rel), "utf8"));
}

/**
 * The three screens that rename, by the namespace each prefixes its errors
 * with. Adding a fourth means adding it here and nowhere else — every guard
 * below walks this object rather than naming files.
 */
const SCREENS = {
  onboarding: read("app/onboarding/page.tsx"),
  settings: read("app/settings/page.tsx"),
  profile: read("app/profile/page.tsx"),
} as const;
const ONBOARDING = SCREENS.onboarding;

const DICTS = { en, si, es, fr, pt, de, hi, zh, ja, ko };

// ── the rules ─────────────────────────────────────────────────────────

test("a name that passes is handed back in the form that gets saved", () => {
  // The bug this shape exists to make impossible: both screens used to check
  // availability against the raw input and then save the trimmed one.
  assert.deepEqual(checkUsername("  brandon  "), { name: "brandon", error: null });
});

test("an uppercase name is folded, not rejected", () => {
  // isUsernameTaken looks the name up with .eq(), which is case sensitive — so
  // a stored "Brandon" and a typed "brandon" are two people to the database.
  assert.deepEqual(checkUsername("Brandon"), { name: "brandon", error: null });
  assert.equal(normalizeUsername("BRANDON"), "brandon");
});

test("a blank name is an error with something to say, not a silent return", () => {
  // /settings did `if (!name) return;` — Save on a field of spaces did nothing
  // and said nothing about it.
  assert.equal(checkUsername("").error, "enterUsername");
  assert.equal(checkUsername("   ").error, "enterUsername");
});

test("the length rules count the trimmed name, not what was typed", () => {
  assert.equal(checkUsername("  ab  ").error, "usernameMin");
  assert.equal(checkUsername(`  ${"a".repeat(USERNAME_MAX)}  `).error, null);
});

test("the shortest allowed name passes and one character less does not", () => {
  // Literals, not USERNAME_MIN: a test that measures itself against the
  // constant moves with it and pins nothing.
  assert.equal(checkUsername("abc").error, null);
  assert.equal(checkUsername("ab").error, "usernameMin");
});

test("the longest allowed name passes and one character more does not", () => {
  assert.equal(checkUsername("a".repeat(20)).error, null);
  assert.equal(checkUsername("a".repeat(21)).error, "usernameMax");
});

test("the bounds are the bounds the screen promises, in every language", () => {
  assert.equal(USERNAME_MIN, 3);
  assert.equal(USERNAME_MAX, 20);
  // onboarding.usernameRule tells the student "3-20 characters" in all nine.
  // Moving a bound without the copy makes the screen lie about its own rule.
  for (const [locale, dict] of Object.entries(DICTS)) {
    const rule = (dict.onboarding as unknown as Record<string, string>).usernameRule;
    assert.ok(rule.includes(String(USERNAME_MIN)), `${locale}.onboarding.usernameRule`);
    assert.ok(rule.includes(String(USERNAME_MAX)), `${locale}.onboarding.usernameRule`);
  }
});

test("letters, numbers and underscores, and nothing else", () => {
  assert.equal(checkUsername("a_1").error, null);
  for (const bad of ["has space", "hyphen-ated", "dot.ted", "emoji🙂", "at@sign", "සිංහල"]) {
    assert.equal(checkUsername(bad).error, "usernameCharset", bad);
  }
});

test("length is checked before charset, so a long bad name says it's long", () => {
  // Not cosmetic: "under 20 characters" is actionable and "letters, numbers and
  // underscores" sends them hunting for a character that isn't the problem.
  assert.equal(checkUsername("!".repeat(USERNAME_MAX + 1)).error, "usernameMax");
});

test("the list of errors is the whole list, so the sentence check can't miss one", () => {
  // USERNAME_ERRORS is what the test below walks, so a rule added without a
  // matching entry would ship untranslated and this suite would say nothing.
  // Probe each rule and require the two to agree in both directions.
  const probes = ["", "ab", "a".repeat(USERNAME_MAX + 1), "bad name"];
  const seen = new Set(probes.map((p) => checkUsername(p).error));
  assert.equal(seen.size, USERNAME_ERRORS.length, "a rule with no entry, or an entry with no rule");
  for (const error of seen) {
    assert.ok(error !== null, "one of these probes stopped being rejected");
    assert.ok(USERNAME_ERRORS.includes(error), `${error} is missing from USERNAME_ERRORS`);
  }
  for (const error of USERNAME_ERRORS) {
    assert.ok(seen.has(error), `${error} is listed but no rule returns it`);
  }
});

test("every error the rules can return has a sentence on every screen, in all nine languages", () => {
  // The suffix is deliberately not a full key: the screens word these
  // differently and keep them in their own namespaces. Nothing else would
  // notice a missing one until a student hit it.
  //
  // /profile's namespace already had an `enterUsername`, holding the field's
  // placeholder — "Enter username", not "Please enter a username." A guard
  // that only asked whether the key resolved would have passed on it while the
  // screen showed a placeholder as an error, so the placeholder moved to
  // `usernamePlaceholder` and this key means the same thing on all three.
  for (const suffix of USERNAME_ERRORS) {
    for (const [locale, dict] of Object.entries(DICTS)) {
      for (const ns of Object.keys(SCREENS) as (keyof typeof SCREENS)[]) {
        const strings = dict[ns] as unknown as Record<string, string>;
        assert.equal(typeof strings[suffix], "string", `${locale}.${ns}.${suffix}`);
        assert.ok(strings[suffix].length > 0, `${locale}.${ns}.${suffix} is empty`);
      }
    }
  }
});

// ── one run at a time ─────────────────────────────────────────────────

test("a second call made while the first is still writing does nothing", () => {
  // The whole point, expressed against the mechanism both screens now use:
  // a flag that is current the moment it's written, not a render later.
  const running = { current: false };
  let runs = 0;
  let release = () => {};
  const guarded = singleFlight(running, async () => {
    runs++;
    await new Promise<void>((r) => { release = r; });
  });
  void guarded();
  void guarded();
  void guarded();
  assert.equal(runs, 1, "three calls in one tick must be one write");
  release();
});

test("the username save is guarded by a ref, not by a frame of state", () => {
  assert.match(ONBOARDING, /const saveUsername = useSingleFlight\(runSaveUsername\);/);
  assert.match(ONBOARDING, /async function runSaveUsername\(\)/);
  // `saving` may still disable the button — it must not be the only guard.
  assert.doesNotMatch(ONBOARDING, /async function saveUsername\(\)/);
});

test("the Enter key goes through the same guard as the button", () => {
  // It didn't. `onKeyDown` called saveUsername() straight through, and the
  // `saving` check it skipped was on the button's disabled attribute anyway —
  // so a held Enter key was the fastest way to two profile rows.
  assert.match(ONBOARDING, /if \(isSubmitEnter\(e\)\) void saveUsername\(\);/);
  assert.doesNotMatch(ONBOARDING, /isSubmitEnter\(e\) && saveUsername\(\)/);
  assert.match(ONBOARDING, /onClick=\{\(\) => void saveUsername\(\)\}/);
});

test("the demo pack insert is guarded the same way", () => {
  // In components/DemoPackOffer.tsx now, where both screens that make the
  // offer share it. Same hazard as the username save above: `opening` reads
  // false for a frame after the first press, so two taps on a phone is a new
  // library that opens with the same pack in it twice.
  const OFFER = read("components/DemoPackOffer.tsx");
  assert.match(OFFER, /const openDemoPack = useSingleFlight\(runOpenDemoPack\);/);
  assert.match(OFFER, /async function runOpenDemoPack\(\)/);
  assert.match(OFFER, /onClick=\{\(\) => void openDemoPack\(\)\}/);
  // The state guard is gone from the function; `opening` stays on the button
  // for the label and the disabled attribute.
  assert.doesNotMatch(OFFER, /if \(!userId \|\| opening\) return;/);
});

test("onboarding writes the profile through the one sanctioned path", () => {
  // A bare upsert with no conflict target is the other way to get a second row.
  // `saveProfileWithOptional` is the same sanctioned path with the attribution
  // columns attached — it calls `saveProfile` for both of its writes.
  assert.match(ONBOARDING, /saveProfile(?:WithOptional)?\(/);
  assert.doesNotMatch(ONBOARDING, /from\("profiles"\)/);
});

// ── one ladder, three screens ─────────────────────────────────────────

test("no screen still carries its own copy of the rules", () => {
  for (const [name, source] of Object.entries(SCREENS)) {
    assert.match(source, /checkUsername\(/, name);
    assert.doesNotMatch(source, /a-zA-Z0-9_/, name);
    assert.doesNotMatch(source, /length < 3/, name);
    assert.doesNotMatch(source, /length > 20/, name);
  }
});

test("each screen prefixes the suffix with its own namespace", () => {
  // The key, wherever the screen builds it. These used to spell it inside a
  // `t()` call; now they store it and translate at the render, so what is
  // being checked is the prefix rather than who holds it.
  for (const [ns, source] of Object.entries(SCREENS)) {
    assert.match(source, new RegExp("`" + ns + "\\.\\$\\{rule\\}`"), ns);
  }
});

test("every input stops at the same length the rules do", () => {
  // /settings' input had no maxLength at all, so it let you type past a cap it
  // would then reject you for. /profile's had none either, and no rule behind
  // it — a 200-character name went straight into the column.
  for (const [name, source] of Object.entries(SCREENS)) {
    assert.match(source, /maxLength=\{USERNAME_MAX\}/, name);
  }
});

test("every screen checks the name is free before taking it", () => {
  // /profile didn't. Two people could hold the same name until the unique
  // index existed to stop them, and it is still not deployed.
  for (const [name, source] of Object.entries(SCREENS)) {
    assert.match(source, /isUsernameTaken\(supabase, name/, name);
  }
});

test("every screen saves the name the rules handed back", () => {
  for (const [screen, source] of Object.entries(SCREENS)) {
    assert.match(source, /const \{ name, error: rule \} = checkUsername\(/, screen);
    // Not the raw state: saving what was typed rather than what was checked is
    // the exact bug two of these were fixed for once already. The id in the
    // middle is deliberately loose — /onboarding resolves its own rather than
    // reading the state, and tests/session-reads.test.ts is where that lives.
    // The field list is open-ended now rather than closed: /onboarding writes
    // the student's language in the same object (one write to profiles, never
    // two — see tests/attribution.test.ts). What is being asserted has not
    // moved: the value beside `username` is `name`, the checked one.
    assert.match(
      source,
      /saveProfile(?:WithOptional)?\(\s*supabase,\s*\w+,\s*\{ username: name[,\s}]/,
      screen,
    );
    assert.doesNotMatch(source, /\.trim\(\)\.toLowerCase\(\)/, screen);
    // The raw input, saved. This is what /profile did, and the shape is short
    // enough to reappear in a hurry.
    assert.doesNotMatch(source, /\{ username: newUsername/, screen);
  }
});

test("every screen's Enter key goes through the same guard as its button", () => {
  // /profile's `onKeyDown={(e) => e.key === "Enter" && saveUsername()}` was the
  // exact line #56 removed from /onboarding, still there.
  for (const [name, source] of Object.entries(SCREENS)) {
    assert.doesNotMatch(source, /e\.key === "Enter" && saveUsername\(\)/, name);
  }
});
