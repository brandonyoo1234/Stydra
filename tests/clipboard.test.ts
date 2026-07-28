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
function fakeDocument(execCommandResult: boolean) {
  const appended: unknown[] = [];
  const body = {
    appendChild: (node: unknown) => { appended.push(node); return node; },
  };
  return {
    appended,
    doc: {
      body,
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
