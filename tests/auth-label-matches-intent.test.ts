/**
 * "Log in", on a button that opens the sign-up form.
 *
 * /auth is one page doing two jobs and `?mode=signup` is the hint that picks
 * which one it opens as: the heading, the filled button, and the job Enter
 * runs (app/auth/page.tsx, and tests/auth-intent.test.ts for the page's half of
 * it). So the mark is a claim about the reader — *this one came here to make an
 * account* — and a claim has to be raised by something that knows.
 *
 * The share gate (since replaced by a signed-out save panel with the same two
 * buttons) is where it stopped being. A classmate opens a share link,
 * finds the pack locked behind two buttons — "Create free account" and "Log in"
 * — and both carried the same marked URL, because one string had been made to
 * serve every exit off the page. A student who already has an account presses
 * the one written for them, lands on a page headed "Create your account" whose
 * filled button says Sign up, types the address they have been signing in with
 * for months, presses Enter, and is told there is already an account with that
 * email (lib/auth-errors.ts). The button that said it knew them didn't.
 *
 * Under it sat the same string again, in the save handler: read a shared pack
 * long enough and the session lapses, and pressing "Save to my packs" pushed
 * the reader at the sign-up form — a reader whose expired session is itself
 * evidence of an account, sent to make a second one.
 *
 * THE RULE: on a control that leads to /auth, the mark and the label are the
 * same claim written twice, so they have to agree — a control whose own words
 * say log in may not carry it, and one whose words say sign up has to. And a
 * navigation the app performs itself has no words in front of the reader at
 * all, so there is nothing there that knows, and it may not carry the mark.
 *
 * The labels are read as text rather than listed as keys: a control says log in
 * if the sentence the reader sees says log in, whether it came from the
 * dictionary or was typed into the JSX. A list of keys is a list of the ones
 * that existed the day it was written.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { block, closeParen, sources, tag, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Leaf = string | { [k: string]: Leaf };

/** Every phrase the app can put in front of a reader, by the key that names it. */
let EN = new Map<string, string>();

before(async () => {
  const en = (await import("../lib/i18n/dictionaries/en")).default as unknown as Record<string, Leaf>;
  EN = flatten(en);
});

function flatten(node: Record<string, Leaf>, prefix = "", out = new Map<string, string>()): Map<string, string> {
  for (const [k, v] of Object.entries(node)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.set(key, v);
    else flatten(v as Record<string, Leaf>, key, out);
  }
  return out;
}

// ── what a label says ───────────────────────────────────────────────────────

/**
 * Which job a phrase offers, or null for a phrase that doesn't say.
 *
 * A label is the control's own name, so it is short and it is not a sentence.
 * That is what separates "Sign in to join" — a button on the invite screen —
 * from "Sign in to view this pack. A free account takes about 30 seconds…",
 * which is the paragraph *between* the share gate's two buttons and describes
 * both of them. Both start with the same two words; only one of them is a
 * promise about where a press goes.
 *
 * "Get started" comes back null on purpose. It is the landing page's signup
 * CTA and it is marked, but nothing in the words says so, and a rule that
 * guessed would be a rule about this codebase's habits rather than about what
 * the reader was told.
 */
export function labelIntent(texts: string[]): "login" | "signup" | null {
  let login = false;
  let signup = false;
  for (const raw of texts) {
    const text = raw.trim();
    if (!text || /[.!?]/.test(text) || text.split(/\s+/).length > 5) continue;
    if (/^(sign\s?up|create\b.*\baccount)/i.test(text)) signup = true;
    else if (/^(log|sign)\s?in\b/i.test(text)) login = true;
  }
  // A control that offers both — the two labels of a ternary — is answering a
  // question this rule isn't asking, and guessing which half the href is for
  // would be the same unfounded claim in a guard.
  if (login && signup) return null;
  return login ? "login" : signup ? "signup" : null;
}

/** Which job a destination claims, once the identifiers are resolved. */
const hrefIntent = (expr: string): "login" | "signup" =>
  /signupPath\s*\(|mode=signup/.test(expr) ? "signup" : "login";

/** Whether a destination is the sign-in page at all, however it was built. */
const leadsToAuth = (expr: string) =>
  /["'`]\/auth\b/.test(expr) || /\b(?:signupPath|loginPath|signInHref)\s*\(/.test(expr);

// ── reading the controls out of the tree ────────────────────────────────────

/** `const x = …` in one file, so an href written as a name can be read. */
function bindings(code: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of code.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*([^\n;]+)/g)) {
    if (!out.has(m[1])) out.set(m[1], m[2]);
  }
  return out;
}

/**
 * A destination with its names substituted in, so `href={signUpHref}` can be
 * weighed as the `signupPath(...)` it is.
 *
 * The bug this file is about was one identifier used twice. A scan that read
 * only the literal call sites would have seen one `signupPath` in the file and
 * had nothing to say about which of the four exits wore it.
 */
function expand(expr: string, consts: Map<string, string>): string {
  let out = expr;
  for (let round = 0; round < 3 && out.length < 4000; round++) {
    const next = out.replace(/[A-Za-z_$][\w$]*/g, (name) => consts.get(name) ?? name);
    if (next === out) break;
    out = next;
  }
  return out;
}

/** The value of `attr` on an opening tag: a `{…}` expression or a literal. */
function attr(open: string, name: string): string | null {
  const at = open.search(new RegExp(`\\b${name}=`));
  if (at === -1) return null;
  const start = at + name.length + 1;
  if (open[start] === "{") return block(open, start).slice(1, -1);
  return open.slice(start, tagEnd(open, start));
}

/** Everything a reader can read inside an element: dictionary lookups and text. */
function labelsOf(element: string): string[] {
  const out: string[] = [];
  let plain = "";
  for (let i = 0; i < element.length; i++) {
    const c = element[i];
    if (c === "{") {
      const inner = block(element, i);
      for (const m of inner.matchAll(/\bt\(\s*"([^"]+)"/g)) out.push(EN.get(m[1]) ?? "");
      i += inner.length - 1;
      continue;
    }
    if (c === "<") { i = tagEnd(element, i) - 1; continue; }
    plain += c;
  }
  for (const chunk of plain.split("\n")) if (chunk.trim()) out.push(chunk.trim());
  return out;
}

type Control = { rel: string; href: string; labels: string[] };

/** Every `<Link>` in the tree that leads to /auth, with what it says on it. */
export function authControls(files: [string, string][]): Control[] {
  const out: Control[] = [];
  for (const [rel, raw] of files) {
    const code = withoutComments(raw);
    const consts = bindings(code);
    for (const m of code.matchAll(/<Link\b/g)) {
      const open = tag(code, m.index);
      const href = attr(open, "href");
      if (href === null) continue;
      const resolved = expand(href, consts);
      if (!leadsToAuth(resolved)) continue;
      out.push({ rel, href: resolved, labels: labelsOf(code.slice(m.index, elementEnd(code, m.index))) });
    }
  }
  return out;
}

/** Past the `</Link>` that closes the one opening at `start`, nesting counted. */
function elementEnd(code: string, start: number): number {
  const open = tag(code, start);
  let i = start + open.length;
  if (open.trimEnd().endsWith("/>")) return i;
  for (let depth = 1; i < code.length; i++) {
    if (code.startsWith("<Link", i)) depth++;
    else if (code.startsWith("</Link>", i) && --depth === 0) return i + "</Link>".length;
  }
  return code.length;
}

type Nav = { rel: string; dest: string };

/** Every place the app sends the browser to /auth itself, nobody having pressed a word. */
export function authNavigations(files: [string, string][]): Nav[] {
  const out: Nav[] = [];
  for (const [rel, raw] of files) {
    const code = withoutComments(raw);
    const consts = bindings(code);
    for (const m of code.matchAll(/router\.(?:push|replace)\(|window\.location\.href\s*=/g)) {
      const after = m.index + m[0].length;
      const written = m[0].endsWith("(")
        ? code.slice(after, closeParen(code, after - 1))
        : code.slice(after).split(";")[0];
      const dest = expand(written.trim(), consts);
      if (leadsToAuth(dest)) out.push({ rel, dest });
    }
  }
  return out;
}

const APP = () => sources().filter(([rel]) => rel.startsWith("app/") || rel.startsWith("components/"));

// ── the rule ────────────────────────────────────────────────────────────────

test("a control that leads to sign in offers the job its own words offer", () => {
  const disagreeing = authControls(APP())
    .map((c) => ({ ...c, said: labelIntent(c.labels) }))
    .filter((c) => c.said !== null && c.said !== hrefIntent(c.href))
    .map((c) => `${c.rel}: "${c.labels.join(" / ")}" -> ${c.href.replace(/\s+/g, " ").trim()}`);
  assert.deepEqual(
    disagreeing, [],
    "the words on these say one of /auth's two jobs and the link asks for the other; " +
    "a reader who already has an account and presses a button that says so is shown " +
    "Create your account and told their own email is taken",
  );
});

test("nothing the app decides by itself says which job the reader came for", () => {
  // A navigation is the app moving the browser with nothing in front of the
  // reader to have meant it. A lapsed session, a guard, a redirect after a
  // read: none of them know whether there is an account, and the one that
  // guessed guessed against its own evidence — the session it just found
  // expired was somebody's.
  const claiming = authNavigations(APP())
    .filter((n) => hrefIntent(n.dest) === "signup")
    .map((n) => `${n.rel} -> ${n.dest.replace(/\s+/g, " ").trim()}`);
  assert.deepEqual(
    claiming, [],
    "these ask /auth to open as a sign-up form on behalf of a reader who pressed nothing that said so",
  );
});

// ── that the rule can see ───────────────────────────────────────────────────

const FIXTURE = [
  'const backHere = `/share/${encodeURIComponent(share_id)}`;',
  "const signUpHref = signupPath(backHere);",
  "const logInHref = signInHref(backHere);",
];

const fixture = (...lines: string[]): [string, string][] => [["app/fixture.tsx", [...FIXTURE, ...lines].join("\n")]];

test("the scan catches a log in button that opens the sign-up form", () => {
  // The defect itself, as it was written: the marked string under the label
  // that says the reader already has an account.
  const found = authControls(fixture('<Link href={signUpHref}>{t("share.logIn")}</Link>'));
  assert.equal(found.length, 1, "the walk didn't reach the link at all");
  assert.equal(labelIntent(found[0].labels), "login", "the label stopped reading as a log in");
  assert.equal(hrefIntent(found[0].href), "signup", "the marked destination stopped reading as a signup");
});

test("and the near misses are left alone", () => {
  // The same href under the label it belongs to, and the same label over the
  // href it belongs to. A rule that flagged either would be a rule about the
  // word signupPath rather than about what the reader was promised.
  for (const [line, why] of [
    ['<Link href={signUpHref}>{t("share.createFreeAccount")}</Link>', "the save panel's other button"],
    ['<Link href={logInHref}>{t("share.logIn")}</Link>', "the fix"],
    ['<Link href={loginPath()}>{t("share.logIn")}</Link>', "an unmarked log in"],
  ]) {
    const [c] = authControls(fixture(line));
    assert.ok(c, `${why}: the walk didn't reach it`);
    assert.equal(labelIntent(c.labels), hrefIntent(c.href), `${why} was flagged`);
  }
  // And a label the words don't decide stays undecided rather than being
  // guessed at from the href it sits next to.
  const [started] = authControls(fixture('<Link href={signUpHref}>{t("landing.nav.getStarted")}</Link>'));
  assert.equal(labelIntent(started.labels), null, "a label that says nothing about the job was read as saying one");
});

test("the navigation half catches it too, and only it", () => {
  const bad = authNavigations(fixture("function f() { router.push(signUpHref); }"));
  assert.equal(bad.length, 1, "the sweep didn't reach the push");
  assert.equal(hrefIntent(bad[0].dest), "signup");
  const good = authNavigations(fixture("function f() { router.replace(logInHref); }"));
  assert.equal(good.length, 1, "the sweep didn't reach the replace");
  assert.equal(hrefIntent(good[0].dest), "login", "an unmarked navigation was read as a claim");
});

test("a phrase that opens like a label but is a paragraph is not a label", () => {
  // Both of these live on the screens this rule polices, and both begin with
  // the two words it looks for. Counted as labels, the old share gate had a log
  // in label on every control it drew, including the one that correctly opened
  // the sign-up form — which is a guard that fails on a screen that is right.
  // The gate and its dictionary key are gone (shared packs read without an
  // account), so its paragraph is kept here verbatim: still the clearest
  // example of the shape.
  assert.equal(
    labelIntent([
      "Sign in to view this pack. A free account takes about 30 seconds — no card needed — and you can study this pack and build your own.",
    ]),
    null
  );
  assert.equal(labelIntent([EN.get("auth.subtitle")!]), null);
  assert.equal(labelIntent([EN.get("auth.errEmailTaken")!]), null);
  // And the short ones still read as what they are, in both directions.
  assert.equal(labelIntent([EN.get("share.logIn")!]), "login");
  assert.equal(labelIntent([EN.get("auth.login")!]), "login");
  assert.equal(labelIntent([EN.get("share.myDashboard")!, EN.get("share.signUpFree")!]), "signup");
  assert.equal(labelIntent([EN.get("share.createFreeAccount")!]), "signup");
  // The invite screen's own offer, which used to read "Sign in to join" and is
  // now the account it always meant. It is checked here because it is the
  // shortest label in the app that has to come out "signup" — one word longer
  // and this rule would stop reading it, and the link under it carries the mark.
  assert.equal(labelIntent([EN.get("invite.joinFree")!]), "signup");
});

test("the walk is still reading the tree", () => {
  // Without this the rule passes loudest when it is broken: a walk that
  // resolves nothing declares every screen in the app honest.
  const controls = authControls(APP());
  // Fourteen on the day this was written — the homepage's six, /try's three,
  // the share view's three, and one each on /invite and /reset-password. A
  // floor, so another way in only raises it.
  assert.ok(controls.length >= 12, `only ${controls.length} links to /auth found — the walk stopped resolving`);
  const decided = controls.filter((c) => labelIntent(c.labels) !== null);
  assert.ok(decided.length >= 6, `only ${decided.length} of them say which job — the labels stopped resolving`);
  // Named, because a walk that lost the screens this rule was written for would
  // still pass on totals alone. Both sides of the share page's signed-out save
  // panel are on the third.
  for (const rel of ["app/landing-page.tsx", "app/try/page.tsx", "app/share/[share_id]/SharePackView.tsx"]) {
    assert.ok(decided.some((c) => c.rel === rel), `${rel} has no link whose label says which job it is`);
  }
  const share = decided.filter((c) => c.rel === "app/share/[share_id]/SharePackView.tsx");
  assert.deepEqual(
    share.map((c) => labelIntent(c.labels)).sort(), ["login", "signup", "signup"],
    "the share page stopped offering both jobs: the nav and the signed-out save panel's two buttons",
  );
  // And the sweep for navigations reaches the handler the second half of this
  // rule was written for — the save whose session had lapsed.
  const navs = authNavigations(APP());
  assert.ok(navs.length >= 8, `only ${navs.length} navigations to /auth found — the sweep stopped resolving`);
  assert.ok(
    navs.some((n) => n.rel === "app/share/[share_id]/SharePackView.tsx"),
    "the shared pack's lapsed-session push is missing from the sweep",
  );
});
