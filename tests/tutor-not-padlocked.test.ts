/**
 * The tutor is free to try, so nothing that opens it may wear a padlock.
 *
 * Until 2026-09-07 the tutor was a feature gate — `enforcePlanFeature(…,
 * "tutor")`, a 403, an UpgradeWall — and the padlocks drawn in front of it were
 * true. Then it became a meter: PLAN_CHAT_QUOTA gives a free account a number
 * of replies a month, typed or spoken, and enforceChatQuota in
 * app/api/chat/route.ts counts them. The home toolkit took its padlock off that
 * day. The "Study with tutor" button on /pack did not, and for eighteen days it
 * told every free student who opened a pack in Safari or Chrome that the tutor
 * was Pro, in front of a tutor that would have answered them. Nothing failed,
 * because nothing held the lock to the plan table: a padlock is markup, the
 * meter is a number in lib/plan.ts, and no test read both.
 *
 * This one does. The rule: while PLAN_CHAT_QUOTA.free is more than zero, no
 * control that opens the tutor is drawn with `<Icon name="lock">` — not a link
 * to /voice-tutor, not the button that opens the chat, not the badge standing
 * in for one on a browser without speech recognition. The pill on /pack says
 * how many replies free comes with instead, and reads that number off the same
 * table the route meters with, so the button cannot promise what the route
 * will refuse.
 *
 * The lock itself is not banned. It still means "this plan does not get this"
 * on the home toolkit's deep-dive and audio-recap rows, on the missing-card
 * tiles under a capped pack and on UpgradeWall, and all four are true. The day
 * the tutor is walled again the first test below fails, and that is the
 * moment to put its padlock back — this file is the list of places to put it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PLAN_CHAT_QUOTA } from "../lib/plan";
import en from "../lib/i18n/dictionaries/en";
import { guardsAt, sources, src, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** `<Icon name="lock">`, the one padlock this codebase draws — components/Icon.tsx. */
const LOCK = /\bname=(?:"lock"|\{\s*"lock"\s*\})/;

const SCREEN_FILES = sources().filter(([rel]) => /^(app|components)\/.*\.tsx$/.test(rel));
/**
 * Every screen, comment-free: a comment explaining the old padlock is not one.
 * Stripped on the line that binds it, which is where tests/source-scan.test.ts
 * looks to tell a stripped read from a raw one before it reaches `tagEnd`.
 */
const SCREENS = SCREEN_FILES.map(([rel, text]) => [rel, withoutComments(text)] as const);

/**
 * The index just past the element that opens at `start`, closing tag included.
 *
 * Counted by name rather than walked as a tree: an element of the same name
 * nested inside is stepped over, and anything else is content. A self-closing
 * opening tag is the whole element.
 */
function elementEnd(source: string, start: number): number {
  const name = /^<([A-Za-z][\w.]*)/.exec(source.slice(start))![1];
  const open = tagEnd(source, start);
  if (source.slice(0, open).trimEnd().endsWith("/>")) return open;
  const re = new RegExp(`<${name}(?=[\\s>/])|</${name}\\s*>`, "g");
  re.lastIndex = open;
  let depth = 1;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    if (m[0].startsWith("</")) {
      if (--depth === 0) return m.index + m[0].length;
    } else if (!source.slice(m.index, tagEnd(source, m.index)).endsWith("/>")) {
      depth++;
    }
  }
  return source.length;
}

/** Every control that takes a student to the tutor, as [file, element source]. */
function tutorEntrances(): [string, string][] {
  const out: [string, string][] = [];
  for (const [rel, text] of SCREENS) {
    for (const m of text.matchAll(/<(Link|a|button)(?=[\s>])/g)) {
      const opening = text.slice(m.index, tagEnd(text, m.index));
      // `openTypedTutor` is lib/tutor-entry.ts: the event on a phone, the
      // rail's field in a window wide enough to have a rail.
      if (!/voice-tutor|open-ai-tutor|openTypedTutor\(/.test(opening)) continue;
      out.push([rel, text.slice(m.index, elementEnd(text, m.index))]);
    }
  }
  return out;
}

/**
 * Every element drawn around the tutor's own name, as [file, element source].
 *
 * The entrances above are found by where they go. This catches the one that
 * goes nowhere: on a browser with no speech recogniser /pack draws the tutor
 * button as a `<span>`, which has no href to find it by and is still the
 * tutor's button as far as a student can tell.
 */
const TUTOR_LABELS = ["pack.studyWithTutor", "nav.voiceTutor"];
function tutorLabelled(): [string, string][] {
  const out: [string, string][] = [];
  for (const [rel, text] of SCREENS) {
    for (const key of TUTOR_LABELS) {
      for (const at of text.matchAll(new RegExp(`t\\("${key.replace(".", "\\.")}"`, "g"))) {
        // The innermost element around the label: walking back from it, the
        // first one to open that has not closed by the time it is reached.
        const opens = [...text.slice(0, at.index).matchAll(/<(Link|a|button|span|div|li)(?=[\s>])/g)];
        const around = opens.reverse().find((m) => elementEnd(text, m.index) > at.index);
        if (around) out.push([`${rel} (${key})`, text.slice(around.index, elementEnd(text, around.index))]);
      }
    }
  }
  return out;
}

const PACK = withoutComments(src("app/pack/[id]/page.tsx"));
const HOME = withoutComments(src("app/signed-in-home.tsx"));

test("the tutor is metered on free, not walled — the premise every other test here stands on", () => {
  assert.ok(
    PLAN_CHAT_QUOTA.free > 0 && Number.isFinite(PLAN_CHAT_QUOTA.free),
    "free no longer gets a finite, non-zero number of tutor replies. If the tutor is Pro again, its padlocks " +
      "are true again: put them back on the controls this file lists, take the allowance pill off /pack, and " +
      "retire this file with them"
  );
  const chat = withoutComments(src("app/api/chat/route.ts"));
  assert.match(chat, /enforceChatQuota\(/, "the chat route stopped metering replies — then what is the pill on /pack counting?");
  assert.doesNotMatch(chat, /enforcePlanFeature\(/, "the chat route is feature-gated again, so free is walled whatever PLAN_CHAT_QUOTA says");
  const gated = /export type GatedFeature\s*=([^;]*);/.exec(withoutComments(src("lib/rate-limit.ts")));
  assert.ok(gated, "lib/rate-limit.ts no longer declares GatedFeature — this test lost track of what is walled");
  assert.doesNotMatch(gated[1], /tutor/, "the tutor is a GatedFeature again");
});

test(
  "no control that opens the tutor is drawn with a padlock",
  { skip: PLAN_CHAT_QUOTA.free > 0 ? false : "the tutor is walled on free, so a padlock on it is true" },
  () => {
    const entrances = tutorEntrances();
    // The sweep has to be looking at something: the tutor link on /pack, the
    // mic in the chat's header, the toolkit row on the home screen.
    assert.ok(entrances.length >= 3, `found only ${entrances.length} ways into the tutor — the scan has stopped matching`);
    assert.ok(
      entrances.some(([rel, el]) => rel === "app/pack/[id]/page.tsx" && el.includes("pack.studyWithTutor")),
      "the /pack tutor link is not among them — the scan missed the one this file was written for"
    );

    // And the one drawn where the browser has no recogniser. It was a `<span>`
    // with no href, found only by its label; since w52 it is a button that
    // opens the typed tutor (tests/pack-tutor-entry.test.ts), so it has to be
    // found both ways.
    const typed = ([rel, el]: [string, string]) =>
      rel.startsWith("app/pack/[id]/page.tsx") && el.startsWith("<button") && el.includes("openTypedTutor(");
    const labelled = tutorLabelled();
    assert.ok(
      entrances.some(typed) && labelled.some(typed),
      "the /pack button for a browser with no recogniser was not found — the scan missed the one control with no href"
    );

    const locked = [...entrances, ...labelled].filter(([, el]) => LOCK.test(el)).map(([rel]) => rel);
    assert.deepEqual(locked, [], "each of these padlocks a tutor that answers a free account");
  }
);

test("the home toolkit opens the tutor for free, and draws its padlock only on a row the plan cannot open", () => {
  const row = /\{\s*href:\s*"#ai-tutor"[^}]*?access:\s*"(\w+)"/.exec(HOME);
  assert.ok(row, "the toolkit has no #ai-tutor row with an `access` — the one control that opens the chat moved");
  assert.equal(row[1], "free", "the tutor row is priced above free again, so free students see it padlocked");
  assert.match(HOME, /if \(access === "free"\) return true;/, "canAccess stopped opening a free row unconditionally");
  const lock = HOME.search(LOCK);
  assert.ok(lock > 0, "the home toolkit draws no padlock at all — then what is this checking?");
  assert.ok(
    guardsAt(HOME, lock).some((g) => /!accessible\b/.test(g)),
    "the toolkit padlock is drawn on a row the student can open"
  );
});

test("the /pack pill says what free comes with, off the table the route meters with, and only to free", () => {
  // The link to the spoken tutor — the typed one's button on the same toolbar
  // carries the same label and a pill of its own.
  const link = tutorEntrances().find(
    ([rel, el]) => rel === "app/pack/[id]/page.tsx" && el.startsWith("<Link") && el.includes("pack.studyWithTutor")
  );
  assert.ok(link, "the /pack tutor link is gone");
  const el = link[1];
  assert.match(
    el,
    /t\("pack\.tutorFreeReplies",\s*\{\s*count:\s*PLAN_CHAT_QUOTA\.free\s*\}\)/,
    "the allowance pill's number must be PLAN_CHAT_QUOTA.free, the number enforceChatQuota refuses at — not a literal"
  );
  const at = PACK.indexOf('t("pack.tutorFreeReplies"');
  const guards = guardsAt(PACK, at);
  assert.ok(
    guards.some((g) => /\bplan === "free"/.test(g)),
    'the allowance pill is not drawn under `plan === "free"` — a subscriber, or a plan read still in flight, would be told their tutor runs out'
  );
  assert.ok(
    guards.some((g) => /PLAN_CHAT_QUOTA\.free > 0/.test(g)),
    'the allowance pill has no `PLAN_CHAT_QUOTA.free > 0` guard — the day free is walled it would read "0 free replies a month"'
  );

  // And the typed tutor's button, which is the whole entrance on a browser
  // without speech recognition (Firefox, most in-app browsers). It said
  // "Typed" and no allowance, so the students with the fewest ways in were the
  // ones not told free comes with replies.
  const pills = [...PACK.matchAll(/t\("pack\.tutorFreeReplies",\s*\{\s*count:\s*PLAN_CHAT_QUOTA\.free\s*\}\)/g)];
  assert.equal(pills.length, 2, "the allowance is said on the voice link and on the typed button, once each");
  for (const pill of pills) {
    const around = guardsAt(PACK, pill.index);
    assert.ok(around.some((g) => /\bplan === "free"/.test(g)), "an allowance pill is drawn to a subscriber, or before the plan is read");
    assert.ok(around.some((g) => /PLAN_CHAT_QUOTA\.free > 0/.test(g)), "an allowance pill would read 0 the day free is walled");
  }
  const typed = tutorEntrances().find(
    ([rel, el]) => rel === "app/pack/[id]/page.tsx" && el.startsWith("<button") && el.includes("openTypedTutor")
  );
  assert.ok(typed, "the /pack typed tutor button is gone");
  assert.match(typed[1], /t\("pack\.tutorTyped"\)/);
  assert.match(typed[1], /t\("pack\.tutorFreeReplies"/, "the typed tutor's button does not say what free comes with");

  const copy = en.pack.tutorFreeReplies;
  for (const form of Object.values(copy)) {
    assert.match(form, /\{count\}/, `"${form}" does not print the count it is sent`);
  }
});
