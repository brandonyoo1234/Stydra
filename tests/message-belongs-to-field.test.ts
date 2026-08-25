/**
 * A message that describes an input has to be about that input.
 *
 * `soleFieldError` attaches its message to a box unconditionally — that is the
 * whole point of it, and lib/field-error.ts says so: the username box on
 * /settings "has one sentence and it is always about that box", so the box is
 * described by it whatever went wrong, including a dropped connection. The
 * sentence and the box are one thing.
 *
 * Which makes writing something else into that state a bigger mistake than it
 * looks. /settings reported a failed account deletion with
 * `setEmailMsg({ type: "error", key: "settings.deleteFailed" })`. The
 * Danger Zone is at the bottom of a long page and has no message slot of its
 * own, so a student who typed DELETE, pressed the button and hit a 500 watched
 * it re-enable in silence while the sentence saying we could not delete their
 * account was painted several hundred pixels up, under "New email address",
 * where it reads as a complaint about their email. Anyone tabbing into that box
 * had the deletion failure read out as its description. And one keystroke in
 * the email field cleared it — the field's own `onChange` does that, correctly,
 * because the message is supposed to be a verdict on the field — so the only
 * record of the failure disappeared on the way to looking for it.
 *
 * The rule here is narrow on purpose. `groupFieldError` messages are attached
 * only when `invalid` names the field, and tests/error-describes-field.test.ts
 * already checks those names resolve; a password form legitimately has one
 * sentence written by validation, by the save, and by the forgot-password link
 * beside it. It is the unconditional attachment that makes `soleFieldError`
 * state a slot with exactly one owner.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources, block, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const SETTINGS = withoutComments(src("app/settings/page.tsx"));

/** The whole JSX element carrying `id="<id>"`, braces and strings balanced. */
function elementWithId(body: string, id: string): string {
  const at = body.indexOf(`id="${id}"`);
  if (at < 0) return "";
  const open = body.lastIndexOf("<", at);
  return open < 0 ? "" : tag(body, open);
}

/** Every top-level `function`/`async function` in a file, name and body. */
function functions(body: string): [string, string][] {
  const found: [string, string][] = [];
  for (const m of body.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
    const open = body.indexOf("{", m.index + m[0].length);
    if (open >= 0) found.push([m[1], block(body, open)]);
  }
  return found;
}

/** `usernameMsg` → `setUsernameMsg`. */
const setterFor = (state: string) => `set${state[0].toUpperCase()}${state.slice(1)}`;

/**
 * Every `soleFieldError(msg, "input-id", …)` in the tree, with the state the
 * input's value is bound to. That binding is what "about this box" means: a
 * handler that never reads it is not answering for it.
 */
function soleOwners() {
  const owners: { file: string; body: string; msg: string; id: string; bound: string }[] = [];
  for (const [file, raw] of sources()) {
    if (!file.startsWith("app/")) continue;
    const body = withoutComments(raw);
    for (const m of body.matchAll(/soleFieldError\(\s*(\w+)\s*,\s*"([^"]+)"/g)) {
      const bound = /value=\{(\w+)\}/.exec(elementWithId(body, m[2]))?.[1] ?? "";
      owners.push({ file, body, msg: m[1], id: m[2], bound });
    }
  }
  return owners;
}

test("the scan is looking at the boxes that own their message", () => {
  const owners = soleOwners();
  // A scan that matches nothing passes every assertion under it. These four are
  // pinned so that renaming the helper, or moving a message off it, fails here
  // and gets read rather than quietly emptying the sweep.
  assert.deepEqual(
    owners.map((o) => `${o.file}:${o.id}`).sort(),
    [
      "app/onboarding/page.tsx:onboarding-username",
      "app/profile/page.tsx:profile-username",
      "app/settings/page.tsx:settings-email",
      "app/settings/page.tsx:settings-username",
    ],
  );
  for (const o of owners) {
    assert.notEqual(o.bound, "", `${o.file}: ${o.id} is described by ${o.msg} but binds no value`);
  }
});

test("nothing writes a sentence into a box it is not about", () => {
  for (const { file, body, msg, id, bound } of soleOwners()) {
    const setter = setterFor(msg);
    for (const [name, fn] of functions(body)) {
      // `setX(null)` is a clear, and any handler may clear. Only a handler that
      // puts a *claim* in the slot has to have standing to make it.
      if (!new RegExp(`\\b${setter}\\(\\s*\\{`).test(fn)) continue;
      assert.match(
        fn,
        new RegExp(`\\b${bound}\\b`),
        `${file}: ${name}() writes ${msg}, which describes #${id}, but never reads ${bound} — ` +
          `whatever it has to say is being said in a box it is not about`,
      );
    }
  }
});

test("the sweep would still catch the deletion failure in the email slot", () => {
  // The shipped line, as a fixture. If the scan above stops seeing this shape
  // it passes for the wrong reason, and the next screen to make this mistake
  // ships with it.
  const asItShipped = `
    const [emailMsg, setEmailMsg] = useState<FieldMsg | null>(null);
    async function runDeleteAccount() {
      if (deleteInput !== "DELETE") return;
      setEmailMsg({ type: "error", key: "settings.deleteFailed" });
    }
    <input id="settings-email" value={newEmail} {...soleFieldError(emailMsg, "settings-email", "m")} />
  `;
  const [[name, fn]] = functions(asItShipped);
  assert.equal(name, "runDeleteAccount");
  assert.ok(/\bsetEmailMsg\(\s*\{/.test(fn), "the fixture's write is not being found");
  assert.doesNotMatch(fn, /\bnewEmail\b/, "the fixture would have passed the rule it is here to fail");
});

test("the deletion answers where the student pressed the button", () => {
  // Both failure paths — a refused response and a request that never came back
  // — and the message they write has to be the Danger Zone's own.
  const deletion = functions(SETTINGS).find(([n]) => n === "runDeleteAccount")?.[1] ?? "";
  assert.notEqual(deletion, "", "runDeleteAccount is gone; this test is not watching anything");
  assert.equal((deletion.match(/setDeleteMsg\(\s*\{/g) ?? []).length, 2);
  for (const other of ["setEmailMsg", "setUsernameMsg", "setPasswordMsg"]) {
    assert.doesNotMatch(deletion, new RegExp(`\\b${other}\\(`), `the deletion writes ${other}`);
  }
});

test("the deletion's message is drawn inside the Danger Zone", () => {
  // Rendered below the confirm and cancel buttons, in the branch the confirm
  // step opens — not in a card the student has scrolled past. The check is that
  // it sits after the buttons and before that branch closes, which is what
  // "where they are looking" reduces to in a file this long.
  const zone = SETTINGS.indexOf('t("settings.dangerZone")');
  assert.ok(zone > 0, "the Danger Zone heading moved");
  const drawn = SETTINGS.indexOf("{deleteMsg && (", zone);
  assert.ok(drawn > 0, "the deletion message is not drawn in the Danger Zone at all");
  assert.ok(
    drawn > SETTINGS.indexOf('t("settings.confirmDelete")', zone),
    "the message is drawn above the button it answers for",
  );
});

test("the deletion failure is announced, and describes nothing", () => {
  const at = SETTINGS.indexOf("{deleteMsg && (");
  const p = SETTINGS.slice(at, SETTINGS.indexOf(")}", at));
  assert.match(p, /role="alert"/, "a failure nobody is told about is the bug one layer down");
  // No `id`, because no input names it in `aria-describedby`. An id here would
  // be the beginning of the same mistake: a slot with a name is a slot
  // something else can be pointed at.
  assert.doesNotMatch(p, /\bid="/);
});

test("a second attempt doesn't run under the first one's failure", () => {
  // The banner has no ✕ and the confirm box is not cleared between attempts, so
  // without this the retry runs with "we couldn't delete your account" standing
  // over it and the student cannot tell which press it belongs to. Cleared on
  // the way in rather than on success, so it is also down while the request is
  // still in flight — the same rule the pack screen's writes follow.
  const deletion = functions(SETTINGS).find(([n]) => n === "runDeleteAccount")?.[1] ?? "";
  const cleared = deletion.indexOf("setDeleteMsg(null)");
  assert.ok(cleared > 0, "the deletion never clears the last attempt's failure");
  assert.ok(cleared < deletion.indexOf("await"), "the failure is cleared after the request has already gone");
});

test("the sample pack still says when it couldn't be opened", () => {
  // Splitting a message off a shared slot is one keystroke away from dropping
  // it: move the writes, forget the render, and the button goes back to
  // re-enabling itself in silence. Both failure paths write the new state, and
  // the screen the button is on draws it.
  //
  // The button moved into components/DemoPackOffer.tsx, because /upload's
  // carry-lost notice makes the same offer and a second copy would drift. That
  // move is also the end of the hazard this test was written for: the offer
  // now owns a slot that nothing else on any screen can write, so the
  // username box's `aria-describedby` has nothing of the demo's to point at.
  const offer = withoutComments(src("components/DemoPackOffer.tsx"));
  const demo = functions(offer).find(([n]) => n === "runOpenDemoPack")?.[1] ?? "";
  assert.notEqual(demo, "", "runOpenDemoPack is gone; this test is not watching anything");
  assert.equal((demo.match(/setFailed\(true\)/g) ?? []).length, 2, "a failure path stopped saying anything");
  assert.match(offer, /\{failed && \(/, "the demo failure is written and never drawn");
  const onboarding = withoutComments(src("app/onboarding/page.tsx"));
  assert.doesNotMatch(onboarding, /setDemoError|demoError/, "the signup screen holds a demo message again");
});

test("the confirm box is never marked wrong by a failure that isn't about it", () => {
  // The student typed DELETE correctly — that is why the request went out.
  // `invalid` on this message would be a second false claim on top of the
  // first, and would put a red ring on the one field in the app where being
  // told you got it wrong is frightening.
  const deletion = functions(SETTINGS).find(([n]) => n === "runDeleteAccount")?.[1] ?? "";
  assert.doesNotMatch(deletion, /invalid:/);
});
