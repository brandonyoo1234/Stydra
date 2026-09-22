/**
 * The name /onboarding puts in the box, for the addresses it used to give up on.
 *
 * Every new account stops at "Choose your username", and for the visitor who
 * came from /claim that form stands between them and the pack they just made
 * an account to keep. The address they signed up with already names them, so
 * it goes in the box — unless the local part was short, in which case they got
 * the empty box the whole feature exists to avoid.
 *
 * `jw@`, `mk@`, `ty@`: two initials is an ordinary address. The stem it leaves
 * is two characters, USERNAME_MIN is three, `checkUsername` said `usernameMin`
 * and the suggestion was thrown away — while `withDigits`, the function
 * directly above it, existed to put digits on the end of a name for exactly
 * the collision case. Too short is a name with room after it.
 *
 * These two lived in app/onboarding/page.tsx, where nothing in this suite can
 * call them: it is a client component and importing it pulls React and
 * next/navigation into a node test. They are rules about what a username may
 * be, lib/username.ts is the file that owns those, and the page already
 * imported from it — so the move is where they should have been, and it is
 * what lets this be a test of the behaviour rather than a scan of the source.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkUsername,
  usernameFromEmail,
  withDigits,
  USERNAME_MIN,
  USERNAME_MAX,
} from "../lib/username";
import { src } from "./source-scan";

/** Whatever comes back must be a name the save would accept. */
function valid(name: string | null, from: string): string {
  assert.ok(name !== null, `${from} suggested nothing`);
  assert.equal(checkUsername(name).error, null, `${from} suggested "${name}", which the save refuses`);
  return name;
}

test("an ordinary address is offered as it is", () => {
  assert.equal(usernameFromEmail("brandon@gmail.com"), "brandon");
  assert.equal(usernameFromEmail("Brandon.Yoo@gmail.com"), "brandonyoo", "dots are what the charset refuses");
  assert.equal(usernameFromEmail("brandon+school@gmail.com"), "brandon", "the tag is the address, not the person");
  assert.equal(usernameFromEmail("a_b9@x.io"), "a_b9");
});

test("a short local part is padded, not thrown away", () => {
  // The defect. Each of these used to come back null and leave an empty box.
  for (const short of ["jw@gmail.com", "mk@stu.siskorea.org", "ty@x.io", "a@b.co", "j.w@gmail.com"]) {
    const name = valid(usernameFromEmail(short), short);
    const stem = short.split("@")[0].replace(/[^a-z0-9_]/g, "");
    assert.ok(name.startsWith(stem), `${short} suggested "${name}", which does not start with "${stem}"`);
    assert.match(name.slice(stem.length), /^\d{2,}$/, `${short} padded with something other than digits`);
  }
});

test("padding is only for the ones that need it", () => {
  // A stem that is already long enough must come back untouched — digits on
  // the end of a name that didn't need them is a serial number for no reason.
  const exactly = "x".repeat(USERNAME_MIN);
  assert.equal(usernameFromEmail(`${exactly}@x.io`), exactly, "the floor itself was treated as under it");
});

test("an address that names nobody still suggests nothing", () => {
  // The case null was written for. Digits alone are not a name; they are a
  // number this screen made up, and offering one is worse than asking.
  for (const empty of ["...@gmail.com", "+tag@gmail.com", "!!!@x.io", "@x.io", "", null, undefined]) {
    assert.equal(usernameFromEmail(empty), null, `"${empty}" produced a name out of nothing`);
  }
});

test("a long address still names its owner, and still fits", () => {
  const long = `${"b".repeat(40)}@gmail.com`;
  const name = valid(usernameFromEmail(long), long);
  assert.equal(name.length, USERNAME_MAX, "a long address is cut to the maximum, not refused for it");
});

test("the collision candidates built from a suggestion are themselves valid", () => {
  // freeNameFor offers [base, withDigits(base, 2), withDigits(base, 3)]. A
  // padded base is the case where that could overflow, so it is checked here
  // rather than assumed.
  for (const addr of ["jw@x.io", "a@x.io", `${"b".repeat(40)}@x.io`, "brandon@x.io"]) {
    const base = valid(usernameFromEmail(addr), addr);
    for (const digits of [2, 3]) {
      const cand = withDigits(base, digits);
      assert.equal(checkUsername(cand).error, null, `withDigits(${base}, ${digits}) = "${cand}" is not a valid name`);
      assert.match(cand.slice(-digits), /^\d+$/, `withDigits(${base}, ${digits}) did not end in ${digits} digits`);
    }
  }
});

test("the exit restates the contract, even though nothing can fail it today", () => {
  // `checkUsername` on the way out is unreachable as the function now stands:
  // an empty stem returns early, the slice holds the maximum, the charset was
  // filtered, and the padding clears the floor — so no input reaches it with a
  // name it would refuse, and removing it changes no answer this file can ask
  // for. That is exactly why it is checked here as source rather than claimed
  // as behaviour: it is not dead weight, it is the one place the three rules
  // are asked rather than reimplemented, and it is what turns a change to
  // USERNAME_MIN, USERNAME_MAX or the pattern into no suggestion instead of a
  // silently invalid one in the box.
  const lib = src("lib/username.ts");
  assert.match(lib, /return checkUsername\(name\)\.error \? null : name;/,
    "usernameFromEmail no longer checks the name it hands back");
});

test("the screen no longer keeps its own copy of these rules", () => {
  // The move is the point: two definitions of "what a username may be" is how
  // /onboarding and /settings drifted in the first place — see the note at the
  // top of lib/username.ts.
  const page = src("app/onboarding/page.tsx");
  assert.ok(!/^function (usernameFromEmail|withDigits)\b/m.test(page), "the page defines one of these again");
  assert.match(page, /import \{[^}]*usernameFromEmail[^}]*\} from "@\/lib\/username"/);
});
