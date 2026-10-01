/**
 * Live Notes keeps its way out of an app's browser after the strip was closed
 * somewhere else.
 *
 * The signed-in "open in your browser" strip has one dismissal for every
 * screen (`stydra-browser-hint-return-dismissed`, lib/webview.ts). On the home
 * page and in settings that is right: the strip is a suggestion there, and a
 * student who said no once should not be asked on every screen. On /notes it
 * is not a suggestion. Inside Instagram the recorder cannot work, the page
 * says so in a red box that names another browser, and the strip's press is
 * the only way to that browser. A student who had pressed × on the home page
 * opened Live Notes to the red box and nothing to press. Nothing failed,
 * because a strip that is not drawn is not an error — so this file is the
 * thing that fails. The rules:
 *
 *  - both strips on /notes are `required`, and no other screen's is;
 *  - a required `return` strip is drawn whatever the stored dismissal says,
 *    and every other strip still goes when its flag is set;
 *  - a required strip has no ×, in either of its shapes — pressing it would
 *    write the flag the home page's strip reads;
 *  - the press and the copy are under nothing that `required` changes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { guardsAt, sources, src, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const NOTES = withoutComments(src("app/notes/page.tsx"));
const HINT = withoutComments(src("components/BrowserHint.tsx"));

const tagsIn = (s: string) => [...s.matchAll(/<BrowserHint\b/g)].map((m) => s.slice(m.index, tagEnd(s, m.index)));
const flat = (g: string) => g.replace(/\s+/g, " ").trim();
const guards = (at: number) => guardsAt(HINT, at).map(flat);
const positions = (needle: string) => {
  const out: number[] = [];
  for (let at = HINT.indexOf(needle); at >= 0; at = HINT.indexOf(needle, at + 1)) out.push(at);
  return out;
};

test("both strips on /notes are required, and they are still the handoff strip", () => {
  const tags = tagsIn(NOTES);
  assert.equal(tags.length, 2, `/notes draws ${tags.length} strips; one per reason the recorder cannot work`);
  for (const tag of tags) {
    assert.match(tag, /\srequired(?=[\s/>])/, `a strip on /notes can be dismissed from another screen: ${tag}`);
    assert.doesNotMatch(tag, /required=\{/, `required is decided by something on /notes: ${tag}`);
    assert.match(tag, /variant="return"/, `required only means anything on the return strip: ${tag}`);
  }
});

test("no other screen's strip is required: a × pressed there is still honoured there", () => {
  let seen = 0;
  for (const [file, source] of sources()) {
    if (file === "app/notes/page.tsx" || file === "components/BrowserHint.tsx") continue;
    for (const tag of tagsIn(withoutComments(source))) {
      seen++;
      assert.doesNotMatch(tag, /\brequired\b/, `${file} draws a strip nobody can close: ${tag}`);
    }
  }
  assert.ok(seen >= 7, `found only ${seen} strips outside /notes; the scan lost them`);
});

test("required is off unless asked for, and only the return strip can be pinned", () => {
  assert.match(HINT, /\n\s*required = false,\n/, "required has no default, or defaults on");
  assert.match(HINT, /\n\s*required\?: boolean;\n/);
  assert.match(HINT, /const ownDismissal = variant === "return";/);
  assert.match(HINT, /const pinned = required && ownDismissal;/);
});

test("a stored dismissal hides every strip but a required return strip", () => {
  // The flag is read into state as it always was, the guard is the one line it
  // always was, and what sits between them is the only place `required` acts.
  assert.match(HINT, /const \[closed, setDismissed\] = useState\(false\);/);
  assert.match(HINT, /setDismissed\(ownDismissal \? browserHintReturnDismissed\(\) : browserHintDismissed\(\)\)/);
  assert.match(HINT, /if \(!inApp \|\| dismissed\) return null;/);
  assert.equal(HINT.split("const dismissed =").length, 2, "dismissed is derived in more than one place");
  assert.doesNotMatch(HINT, /\bclosed\b(?![,\]] setDismissed| && !pinned)/, "the stored flag is read somewhere the pin does not reach");

  // The two derivations, run rather than read: lifted out of the source and
  // asked every case.
  const pinnedExpr = /const pinned = ([^;]+);/.exec(HINT)?.[1];
  const dismissedExpr = /const dismissed = ([^;]+);/.exec(HINT)?.[1];
  assert.ok(pinnedExpr && dismissedExpr, "the pin or the verdict is no longer a single expression");
  const verdict = new Function("required", "ownDismissal", "closed",
    `const pinned = ${pinnedExpr}; return ${dismissedExpr};`) as (r: boolean, o: boolean, c: boolean) => boolean;
  for (const required of [false, true]) {
    for (const ownDismissal of [false, true]) {
      for (const closed of [false, true]) {
        const want = closed && !(required && ownDismissal);
        assert.equal(verdict(required, ownDismissal, closed), want,
          `required=${required} return=${ownDismissal} flag=${closed}: the strip is ${want ? "drawn" : "hidden"} and should not be`);
      }
    }
  }
  // Said once in words, since it is the whole item: flag set, strip required.
  assert.equal(verdict(true, true, true), false, "a required return strip is hidden by a × pressed elsewhere");
  assert.equal(verdict(false, true, true), true, "the home page's strip came back after its ×");
});

test("a required strip has no ×, in either shape, and keeps the press and the copy", () => {
  const xs = positions("onClick={dismiss}");
  assert.equal(xs.length, 2, `BrowserHint draws ${xs.length} × buttons; both of its shapes have one`);
  for (const at of xs) {
    assert.ok(guards(at).some((g) => /^!pinned &&/.test(g)),
      `a × is drawn on a required strip: ${JSON.stringify(guards(at))}`);
  }
  // `dismiss` has no other caller: nothing else can write the shared flag.
  assert.equal(HINT.split("dismiss()").length, 2, "dismiss() is called from somewhere other than a ×");

  const presses = positions("data-handoff");
  const copies = positions("onClick={() => void copyLink()}");
  assert.equal(presses.length, 2);
  assert.equal(copies.length, 2);
  for (const at of [...presses, ...copies]) {
    assert.ok(!guards(at).some((g) => /\bpinned\b|\brequired\b/.test(g)),
      `the way out is drawn or hidden on whether the strip is required: ${JSON.stringify(guards(at))}`);
  }
  // And the pin is used for exactly those three things: the verdict and two ×.
  assert.equal(HINT.split(/\bpinned\b/).length - 1, 4, "pinned is read somewhere this file does not know about");
});
