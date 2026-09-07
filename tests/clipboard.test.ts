/**
 * The copy buttons, and the "Copied!" that wasn't.
 *
 * Five buttons — the pack share link, the pack invite link, the /share page
 * link, and the support address on /terms and /privacy — were all written the
 * same way: `navigator.clipboard.writeText(x)` with no await, followed by an
 * unconditional success message. Neither half survives contact with a browser
 * that says no.
 *
 * `navigator.clipboard` is undefined outside a secure context, so the first
 * line is a synchronous TypeError, not a rejected promise — the handler dies
 * before the message is even set. Where it does exist, `writeText` rejects:
 * "Document is not focused" is routine, and Safari refuses writes it doesn't
 * attribute to a gesture. In every one of those cases the student was shown a
 * green tick and pasted whatever was in their clipboard beforehand. On the
 * invite link that is the referral loop failing silently; on /privacy it is
 * the only route to a refund.
 *
 * There is no DOM here, which is convenient for once: "no clipboard at all" is
 * exactly the case the old code crashed on, and it's the default in Node.
 */
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { copyText } from "../lib/clipboard";
import { tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

// ── Stubs ──────────────────────────────────────────────────────────────────

/** Replace a global for one test. Both are configurable getters in Node. */
function stub(name: "navigator" | "document", value: unknown) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
const originals = new Map<string, PropertyDescriptor | undefined>([
  ["navigator", Object.getOwnPropertyDescriptor(globalThis, "navigator")],
  ["document", Object.getOwnPropertyDescriptor(globalThis, "document")],
]);
afterEach(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete (globalThis as Record<string, unknown>)[name];
  }
});

/** Just enough document for the execCommand fallback to run against. */
function fakeDocument(execCommandResult: boolean, activeElement: unknown = undefined) {
  const appended: unknown[] = [];
  const restored: string[] = [];
  const body = {
    appendChild: (node: unknown) => { appended.push(node); return node; },
    // Focusing `<body>` is how a browser says nothing is focused. A call here
    // is the restore having taken that literally.
    focus: () => restored.push("body"),
  };
  return {
    appended,
    restored,
    doc: {
      body,
      activeElement,
      createElement: () => ({
        style: { cssText: "" },
        value: "",
        setAttribute: () => {},
        select: () => {},
        setSelectionRange: () => {},
        remove() { appended.splice(appended.indexOf(this), 1); },
      }),
      getSelection: () => null,
      execCommand: () => execCommandResult,
    },
  };
}

// ── The promise is awaited, and its answer is used ─────────────────────────

test("a successful write reports success, with the text it was given", async () => {
  let written: string | null = null;
  stub("navigator", { clipboard: { writeText: async (t: string) => { written = t; } } });
  assert.equal(await copyText("https://stydra.xyz/share/abc"), true);
  assert.equal(written, "https://stydra.xyz/share/abc");
});

test("a rejected write reports failure instead of a green tick", async () => {
  // The real message here is "Document is not focused" — a DOMException, not a
  // programming error, and one nobody can prevent from the page.
  stub("navigator", { clipboard: { writeText: async () => { throw new DOMException("Document is not focused"); } } });
  assert.equal(await copyText("anything"), false);
});

test("no clipboard API at all is a false, not a TypeError", async () => {
  // Every plain-http origin: a phone pointed at a laptop's LAN address, a
  // school network terminating TLS at a proxy. `navigator.clipboard` is
  // undefined there, so the old `navigator.clipboard.writeText(x)` threw
  // before it could even lie about having worked.
  stub("navigator", {});
  assert.equal(await copyText("anything"), false);
});

test("no navigator at all is a false, not a ReferenceError", async () => {
  stub("navigator", undefined);
  assert.equal(await copyText("anything"), false);
});

test("nothing to copy is never a success", async () => {
  // shareUrl and inviteUrl are both nullable, and an empty write would clear
  // the student's clipboard while telling them we'd filled it.
  stub("navigator", { clipboard: { writeText: async () => {} } });
  assert.equal(await copyText(""), false);
});

// ── The fallback ───────────────────────────────────────────────────────────

test("a rejected write falls back to the old copy, and that answer counts", async () => {
  stub("navigator", { clipboard: { writeText: async () => { throw new Error("nope"); } } });
  const { doc, appended } = fakeDocument(true);
  stub("document", doc);
  assert.equal(await copyText("text"), true);
  assert.deepEqual(appended, [], "the scratch textarea was left in the page");
});

test("a fallback that also fails is still reported honestly", async () => {
  stub("navigator", {});
  const { doc, appended } = fakeDocument(false);
  stub("document", doc);
  assert.equal(await copyText("text"), false);
  assert.deepEqual(appended, [], "the scratch textarea was left in the page");
});

test("a fallback that throws is caught, and the textarea still goes away", async () => {
  stub("navigator", {});
  const { doc, appended } = fakeDocument(true);
  doc.execCommand = () => { throw new Error("execCommand is gone"); };
  stub("document", doc);
  assert.equal(await copyText("text"), false);
  assert.deepEqual(appended, [], "the scratch textarea was left in the page");
});

test("no document either — the server, and any browser with neither path", async () => {
  stub("navigator", {});
  stub("document", undefined);
  assert.equal(await copyText("text"), false);
});

// ── And it puts back what it took ──────────────────────────────────────────

test("the field the reader was about to copy from keeps its focus and its caret", async () => {
  // The fallback's scratch textarea has to take focus to be copied from, and
  // the browser does not hand it back: focus lands on `<body>`, a phone's
  // keyboard closes, and any selection is gone. That matters most in the place
  // this function is the fallback *for* — /pack/[id] and /upgrade draw the link
  // in a read-only field on a refusal so it can be copied by hand, and pressing
  // the button once more used to clear the selection being reached for.
  stub("navigator", {});
  const seen: string[] = [];
  const link = {
    focus: () => seen.push("focus"),
    selectionStart: 0,
    selectionEnd: 28,
    setSelectionRange: (a: number, b: number) => seen.push(`select ${a}-${b}`),
  };
  const { doc } = fakeDocument(true, link);
  stub("document", doc);
  assert.equal(await copyText("https://stydra.xyz/invite/a"), true);
  assert.deepEqual(seen, ["focus", "select 0-28"]);
});

test("nothing was focused, so nothing is focused back", async () => {
  // `document.activeElement` is `<body>` when nothing has focus, and focusing
  // the body is not the same as leaving focus alone — on iOS it dismisses the
  // keyboard and scrolls.
  stub("navigator", {});
  const { doc, restored } = fakeDocument(true);
  doc.activeElement = doc.body;
  stub("document", doc);
  assert.equal(await copyText("text"), true);
  assert.deepEqual(restored, [], "the restore focused the body");
});

test("an element with no caret is focused back without one", async () => {
  // `document.activeElement` is an Element, and most of them are not fields.
  // The copy button itself is the usual one.
  stub("navigator", {});
  const seen: string[] = [];
  const { doc } = fakeDocument(true, { focus: () => seen.push("focus") });
  stub("document", doc);
  assert.equal(await copyText("text"), true);
  assert.deepEqual(seen, ["focus"]);
});

test("a field that refuses a caret still gets its focus, and the copy still counts", async () => {
  // `setSelectionRange` throws on an input whose type has no selection — email,
  // number. Thrown out of the `finally`, it would replace the answer the caller
  // is waiting on with an exception nobody catches.
  stub("navigator", {});
  const seen: string[] = [];
  const field = {
    focus: () => seen.push("focus"),
    selectionStart: 0,
    selectionEnd: 0,
    setSelectionRange: () => { throw new DOMException("does not support selection"); },
  };
  const { doc } = fakeDocument(true, field);
  stub("document", doc);
  assert.equal(await copyText("text"), true);
  assert.deepEqual(seen, ["focus"]);
});

// ── Somewhere to fail back to ──────────────────────────────────────────────

/** The whole `<input …>` an attribute sits inside, handlers and all. */
function fieldWith(code: string, attr: string): string {
  const at = code.indexOf(attr);
  assert.notEqual(at, -1, `nothing on the page is written ${attr}`);
  const open = code.lastIndexOf("<input", at);
  assert.notEqual(open, -1, `${attr} is not on an input`);
  return tag(code, open);
}

test("a copy the clipboard refused leaves the link where it can be taken by hand", () => {
  // "Copy failed" is only half an answer, and on /pack/[id] it used to be the
  // whole of one: every owner control in that header row is `hidden sm:*`, so a
  // phone had no copy button at all and the link was drawn as a paragraph —
  // a URL a reader can see, cannot select cleanly, and has no other route to.
  // So each link is a read-only field that selects itself on focus, and the
  // handler puts focus there when the clipboard says no.
  const code = withoutComments(src("app/pack/[id]/page.tsx"));
  const links: [handler: string, ref: string, name: string][] = [
    ["copyLink", "shareField", "pack-share-link"],
    ["copyInviteLink", "inviteField", "pack-invite-link"],
  ];
  for (const [handler, ref, name] of links) {
    assert.match(
      code,
      new RegExp(`async function ${handler}\\(\\)[\\s\\S]{0,240}?if \\(!ok\\) ${ref}\\.current\\?\\.focus\\(\\);`),
      `${handler} reports a failure and leaves the reader nothing to do about it`,
    );
    const field = fieldWith(code, `name="${name}"`);
    assert.match(field, new RegExp(`ref=\\{${ref}\\}`), `${name} is not the field ${handler} focuses`);
    assert.match(field, /\breadOnly\b/, `${name} can be typed over, so the link is one keypress from gone`);
    assert.match(field, /onFocus=\{\(e\) => e\.currentTarget\.select\(\)\}/,
      `${name} takes focus without selecting, so there is still nothing to copy`);
  }
});

test("each copy is offered by at least one button a phone can see", () => {
  // The pack header's owner row was `hidden sm:*` throughout — noted again
  // beside the delete-pack panel, which is in the page body for exactly this
  // reason. So a copy offered only from that row is a copy a phone does not
  // have, and the panel below is where the link and its button live. The row's
  // ways *in* are visible now (tests/panel-has-a-way-in.test.ts), but its copy
  // of a copy button is still not, so this stays per handler rather than per
  // button: the header keeps its duplicate.
  const code = withoutComments(src("app/pack/[id]/page.tsx"));
  for (const handler of ["copyLink", "copyInviteLink"]) {
    const buttons: string[] = [];
    for (const m of code.matchAll(new RegExp(`void ${handler}\\(\\)`, "g"))) {
      const open = code.lastIndexOf("<button", m.index);
      assert.notEqual(open, -1, `${handler} is wired to something that is not a button`);
      buttons.push(tag(code, open));
    }
    assert.ok(buttons.length > 0, `${handler} is no longer wired to a button`);
    assert.ok(
      buttons.some((b) => !/\bhidden\b/.test(b)),
      `every button wired to ${handler} is hidden below sm:, so a phone cannot copy the link`,
    );
  }
});

// ── Nobody talks to the clipboard directly any more ────────────────────────

const APP_FILES = (() => {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (e.name.endsWith(".tsx") || e.name.endsWith(".ts")) out.push(rel);
    }
  };
  walk("app");
  walk("components");
  return out;
})();

test("no screen calls navigator.clipboard itself", () => {
  // The unguarded call is the whole bug. Keeping it in one file means the
  // insecure-context crash and the unhandled rejection are handled once.
  const offenders = APP_FILES.filter((f) => /navigator\.clipboard/.test(src(f)));
  assert.deepEqual(offenders, [], `these use the clipboard API directly: ${offenders.join(", ")}`);
});

test("every copy button goes through the helper", () => {
  for (const f of [
    "app/pack/[id]/page.tsx",
    "app/share/[share_id]/SharePackView.tsx",
    "components/CopyEmail.tsx",
  ]) {
    assert.match(src(f), /from "@\/lib\/clipboard"/, `${f} doesn't import copyText`);
    assert.match(src(f), /copyText\(/, `${f} imports copyText but never calls it`);
  }
});

test("every copy button has somewhere to put a failure", () => {
  // Named per button rather than per file. app/pack/[id]/page.tsx has two of
  // them, and a file-wide grep for the key stays green while one of the two
  // quietly goes back to reporting a failure as a success.
  const buttons: [file: string, state: string][] = [
    ["app/pack/[id]/page.tsx", "copied"],
    ["app/pack/[id]/page.tsx", "inviteCopied"],
    ["app/share/[share_id]/SharePackView.tsx", "copied"],
  ];
  for (const [f, state] of buttons) {
    const code = src(f);
    assert.ok(
      code.includes(`const [${state}, `) && new RegExp(`\\[${state},[^\\]]*\\] = useState<CopyState>`).test(code),
      `${f}: ${state} is a boolean again, so there are only two things it can say`,
    );
    assert.ok(
      code.includes(`${state} === "failed" ? t("pack.copyFailed")`),
      `${f}: ${state} never renders a failure`,
    );
  }
});

test("the failure label exists in every language", async () => {
  // Typed against en.ts, so a missing key is already a compile error for the
  // other eight. What isn't checked anywhere else is one of them being left in
  // English — the label only ever appears on a failure, so nobody would see it.
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const locale of LOCALES) {
    const out = translate(locale, "pack.copyFailed");
    assert.notEqual(out, "pack.copyFailed", `${locale} renders the key path`);
    assert.ok(out.trim().length > 0, `${locale} is blank`);
    if (locale !== "en") assert.notEqual(out, "Copy failed", `${locale} was left in English`);
  }
});

// ── The support address survives a second click ────────────────────────────

test("the delegate remembers the real label, not whatever it last wrote", () => {
  // Two clicks inside the two-second window used to capture "✓ Copied!" as the
  // original, and the second timer then wrote that back for good — so the
  // contact address on /privacy became the word "Copied" until a reload.
  const code = src("components/CopyEmail.tsx");
  assert.ok(
    !/const original = el\.textContent;/.test(code),
    "the restore value is read off the element again on every click",
  );
  assert.match(code, /WeakMap/, "nothing remembers the label between clicks");
  assert.match(code, /clearTimeout/, "the previous restore timer is never cancelled");
});

test("the delegate waits for the copy before it claims one", () => {
  const code = src("components/CopyEmail.tsx");
  assert.match(code, /copyText\(EMAIL\)\.then\(\(ok\) =>/);
});
