/**
 * The picker is live for a second before the thing that can overrule it lands.
 *
 * app/language-provider.tsx sets `ready` as soon as the first dictionary is
 * applied, and only then starts the cross-device refinement: a dynamic chunk,
 * `auth.getUser()`, then `readProfile` — three awaits, which is a second or
 * more on mobile data. The globe is on screen and working that whole time,
 * and the continuation that resumes afterwards is holding the `chosen` it
 * captured before anyone touched it.
 *
 * So a reader whose row says `ko`, on a laptop with empty storage and an
 * English browser, opens the globe in that window and picks Spanish. The sync
 * comes back, sees `remote !== chosen`, and turns the page Korean — rewriting
 * localStorage to match, with `es` already on its way to the row, so the next
 * load flips the other way. The quieter half is the branch above it: with
 * `profiles.language` NULL, which is the ordinary case since
 * db/language-unset.sql, the sync writes `chosen` — the auto-detected language
 * that was just rejected — and because it is issued after the pick's own save
 * it lands last. The screen looks right and the account has recorded the wrong
 * answer, which is what the next device and the retention email in
 * app/api/cron/reminders read.
 *
 * None of that is visible in a type check or a build, and none of it happens
 * at all unless the pick lands inside a window nothing in this suite can open.
 * What can be checked is the wiring: that the flag exists, that it is raised
 * before the pick does anything that can await, and that every write the sync
 * still has left to make asks about it — including the one after its own last
 * await, because a chunk is a network round trip and the pick fits inside one
 * as easily as before it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PROVIDER = withoutComments(src("app/language-provider.tsx"));

/** The profile refinement: everything the mount effect does after the awaits begin. */
function sync() {
  const from = PROVIDER.indexOf("if (asked");
  const to = PROVIDER.indexOf("const setLocale");
  assert.ok(from > 0 && to > from, "the mount effect's profile sync moved; this file checks nothing");
  return PROVIDER.slice(from, to);
}

/** The one line `needle` sits on, so a check reads like the source does. */
function lineWith(source: string, needle: string) {
  const at = source.indexOf(needle);
  assert.ok(at > 0, `no ${needle} here any more`);
  return source.slice(source.lastIndexOf("\n", at) + 1, source.indexOf("\n", at));
}

test("the pick is remembered somewhere the awaits in flight can see", () => {
  // A ref, not state. The continuations that have to be stopped were created
  // before the pick and closed over the render that made them; a re-render
  // does not reach them, and nothing draws from this, so state would be the
  // wrong shape twice over.
  assert.match(PROVIDER, /const picked = useRef\(false\)/,
    "the provider no longer records that the reader picked a language");
});

test("the flag is raised before the pick does anything that can await", () => {
  const at = PROVIDER.indexOf("const setLocale");
  assert.ok(at > 0, "the provider no longer exposes setLocale");
  const body = PROVIDER.slice(at, PROVIDER.indexOf("}, []);", at));
  const raise = body.indexOf("picked.current = true");
  assert.ok(raise > 0, "setLocale no longer records that the reader picked a language");
  // Both of these are what the sync races, and either one landing first is a
  // window where the sync resumes against a stale answer.
  for (const later of ["await", "localStorage.setItem"]) {
    const found = body.indexOf(later);
    assert.ok(found < 0 || raise < found, `setLocale reaches ${later} before it says the reader picked`);
  }
});

test("every write the sync has left to make asks whether the reader picked", () => {
  const body = sync();
  // The entry exit, which is the cheap one: a pick already made means there is
  // no refinement to do at all.
  assert.match(body, /if \(asked \|\| picked\.current\) return;/,
    "the sync starts without asking whether the reader has already picked");
  // The NULL-profile fill, which is the write with no screen change to give it
  // away — see db/language-unset.sql and tests/language-unset.test.ts.
  assert.match(lineWith(body, "saveProfile("), /picked\.current/,
    "the sync fills an empty profiles.language without asking whether the reader picked");
  // And the adopt, which is the one that moves the page.
  assert.match(body, /if \(remote !== chosen && !picked\.current\)/,
    "the sync adopts a cross-device preference without asking whether the reader picked");
});

test("the sync asks again on the far side of its own last await", () => {
  const body = sync();
  const chunk = body.indexOf("adoptLocale(remote)");
  const apply = body.indexOf("setLocaleState(", chunk);
  assert.ok(chunk > 0 && apply > chunk, "the adopt no longer loads a dictionary before applying it");
  // A dictionary chunk is a network round trip. The condition that let this
  // adopt through was read before it, and the pick fits inside it as easily as
  // before it — the same reason `cancelled` is asked twice.
  assert.match(body.slice(chunk, apply), /picked\.current/,
    "the adopt applies a dictionary it decided to load before the reader picked");
});

test("nothing in the sync reads the flag through a stale copy", () => {
  // `picked.current`, never a `const picked = picked.current` hoisted above an
  // await. That reads the same at a glance and reintroduces exactly the bug
  // this file is about: a value captured on the near side of the round trip.
  for (const m of sync().matchAll(/\bpicked\b/g)) {
    const after = sync().slice(m.index + "picked".length, m.index + "picked".length + 8);
    assert.match(after, /^\.current/, "the sync reads `picked` as something other than a live ref");
  }
  assert.doesNotMatch(sync(), /=\s*picked\.current\s*;/,
    "the sync copies the flag into a local, which is the stale read again");
});
