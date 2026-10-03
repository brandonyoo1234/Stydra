/**
 * A profile read that failed is a question nobody answered, not an empty row.
 *
 * Two readers took only `row` from `readProfile` and threw the `error` beside it
 * away, so a timeout and an account with no row came out the same.
 *
 *  - app/language-provider.tsx read `remote` as "never set" and wrote this
 *    device's guess into `profiles.language` — over the Sinhala the student had
 *    chosen, on any load whose read was slow. Reminder mails are written in
 *    that column, so the overwrite outlived the page.
 *  - app/onboarding/page.tsx, which every Google sign-in passes, read it as
 *    "no username yet" and offered a suggested name; Continue then replaced the
 *    handle friends find them by, rewrote the language, and reported a second
 *    complete_registration to Meta from a device without the first one's mark.
 *
 * Both are checked here by mounting the real screens against a stand-in
 * Supabase (tests/language-live.ts) and counting what reaches the table.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";

import {
  backend, failedRead, local, mountProvider, openAt, profileReads, profileWrites,
  resetBackend, settle, signIn, until,
} from "./language-live";
import { lookUpUsername } from "../lib/username-lookup";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// The Supabase client keeps a refresh timer; nothing else holds the process.
after(() => { setTimeout(() => process.exit(process.exitCode ?? 0), 50).unref(); });

const STORAGE_KEY = "stydra-lang";

test("the provider: a failed read writes nothing and leaves the page in the language it has", async () => {
  resetBackend();
  local.clear();
  signIn();
  backend.profiles = failedRead;
  const page = await mountProvider(openAt("/dashboard"));
  await until("the provider asked for the row", () => profileReads().length === 1);
  await settle(400);
  assert.deepEqual(profileWrites(), [],
    "a read that failed was taken as an empty row, and this device's guess was written over the account's language");
  assert.equal(page.i18n().locale, "en");
  assert.equal(local.getItem(STORAGE_KEY), null, "a failed read decided the stored language");
  page.leave();
});

test("the provider, control: a row that says si turns the page Sinhala and writes nothing", async () => {
  resetBackend();
  local.clear();
  signIn();
  backend.profiles = () => ({ status: 200, body: [{ language: "si", plan: "free" }] });
  const page = await mountProvider(openAt("/dashboard"));
  await until("the page turned to the account's language", () => page.i18n().locale === "si");
  await settle();
  assert.deepEqual(profileWrites(), []);
  page.leave();
});

test("the provider, control: an account with no row is still told what this device reads", async () => {
  resetBackend();
  local.clear();
  signIn();
  backend.profiles = () => ({ status: 200, body: [] });
  const page = await mountProvider(openAt("/dashboard"));
  await until("the empty row was filled in", () => profileWrites().length > 0);
  assert.deepEqual(profileWrites()[0].body, { language: "en" });
  page.leave();
});

// ── onboarding ─────────────────────────────────────────────────────────────

test("the lookup: a failed read is asked again, and is never 'no username'", async () => {
  const waits: number[] = [];
  const sleep = async (ms: number) => { waits.push(ms); };
  const fail = { row: null, error: { code: "XX000" } };

  let asks = 0;
  const recovers = await lookUpUsername(async () => (++asks < 3 ? fail : { row: { username: "kasun" }, error: null }), sleep);
  assert.deepEqual(recovers, { kind: "answered", row: { username: "kasun" } });
  assert.equal(asks, 3);
  assert.equal(waits.length, 2, "each retry waits first");

  asks = 0;
  const never = await lookUpUsername(async () => { asks++; return fail; }, sleep);
  assert.deepEqual(never, { kind: "failed" });
  assert.ok(asks > 1 && asks <= 4, `bounded: ${asks} asks`);

  asks = 0;
  const throws = await lookUpUsername(async () => { asks++; throw new Error("storage refused"); }, sleep);
  assert.deepEqual(throws, { kind: "failed" }, "a read that throws is not an empty row either");

  // An answer with no row is an answer, asked once.
  asks = 0;
  assert.deepEqual(await lookUpUsername(async () => { asks++; return { row: null, error: null }; }, sleep), { kind: "answered", row: null });
  assert.equal(asks, 1);
});

test("onboarding offers a name only after a read that answered", () => {
  const page = withoutComments(src("app/onboarding/page.tsx"));
  const lookup = page.indexOf("lookUpUsername(");
  assert.ok(lookup > 0, "onboarding no longer asks through lookUpUsername");
  // The read inside it keeps its error, which is what lookUpUsername decides on.
  assert.match(page.slice(lookup, lookup + 400), /const \{ row, error \} = await readProfile/);
  const failed = page.indexOf('found.kind === "answered"', lookup);
  const suggest = page.indexOf("freeNameFor(user)", lookup);
  const setId = page.indexOf("setUserId(user.id);\n", lookup);
  assert.ok(failed > lookup && suggest > failed && setId > failed,
    "the suggested name or the account id can be reached before a failed read is ruled out");
});

// The page itself, mounted, the way the auditor saw it: /onboarding?next=/dashboard
// for an account that already has a name, with its first read failing.
type Onboarded = { replaced: string[]; text: () => string; press: (label: string) => void; leave: () => void };

async function openOnboarding(): Promise<Onboarded> {
  const win = openAt("/onboarding?next=%2Fdashboard");
  const { createElement } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const { SearchParamsContext, PathnameContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime");
  const { visibleText, elements } = await import("./share-page-dom");
  const Page = (await import("../app/onboarding/page")).default;
  const replaced: string[] = [];
  const router = { push: (h: string) => { replaced.push(h); }, replace: (h: string) => { replaced.push(h); }, prefetch() {}, back() {}, forward() {}, refresh() {} };
  const container = win.document.createElement("div");
  win.document.body.appendChild(container);
  const root = createRoot(container as never, { onUncaughtError: (e) => { throw e; } });
  root.render(
    createElement(AppRouterContext.Provider, { value: router as never },
      createElement(PathnameContext.Provider, { value: "/onboarding" },
        createElement(SearchParamsContext.Provider, { value: new URLSearchParams("next=%2Fdashboard") as never },
          createElement(Page)))),
  );
  await until("the first render", () => container.childNodes.length > 0);
  return {
    replaced,
    text: () => visibleText(container),
    press(label) {
      const hit = elements(container).filter((e) => e.el.tagName === "BUTTON" && e.visible && e.el.textContent === label);
      assert.equal(hit.length, 1, `one visible button reading ${label}`);
      const bag = hit[0].el as unknown as Record<string, { onClick?: () => void } | undefined>;
      const key = Object.keys(bag).find((k) => k.startsWith("__reactProps$"));
      bag[key!]!.onClick!();
    },
    leave: () => root.unmount(),
  };
}

const suggestionsAsked = () => backend.seen.filter((s) => s.path.startsWith("/rest/v1/public_profiles"));

test("onboarding: a named account whose first read fails is sent on, never offered a name", async () => {
  resetBackend();
  local.clear();
  signIn();
  let asks = 0;
  backend.profiles = () => (++asks === 1 ? failedRead() : { status: 200, body: [{ username: "kasun", plan: "free" }] });
  const page = await openOnboarding();
  await until("the screen asked for the row", () => profileReads().length >= 1);
  await until("the screen settled", () => page.replaced.length > 0 || suggestionsAsked().length > 0, 8000);
  assert.deepEqual(suggestionsAsked(), [], "a failed read sent the account to the suggested-name form");
  assert.deepEqual(page.replaced, ["/dashboard"]);
  assert.deepEqual(profileWrites(), []);
  assert.deepEqual(Object.keys(local).filter((k) => k.startsWith("stydra-registered")), [], "a registration was reported");
  page.leave();
});

test("onboarding: a read that keeps failing is said, with Retry, and Retry asks again", async () => {
  resetBackend();
  local.clear();
  signIn();
  backend.profiles = failedRead;
  const page = await openOnboarding();
  await until("the screen said it could not load", () => page.text().includes("common.loadFailed"), 9000);
  const reads = profileReads().length;
  assert.ok(reads >= 2 && reads <= 4, `bounded retries: ${reads} reads`);
  assert.deepEqual(suggestionsAsked(), []);
  assert.doesNotMatch(page.text(), /onboarding\.continue/, "the name form stands under a read nobody answered");
  assert.doesNotMatch(page.text(), /onboarding\.(chooseUsername|namePicked)/, "the screen asks for a name it may already have");
  // Retry's own read is held out, and the form does not come back under it.
  let answer: (r: { status: number; body: unknown }) => void = () => {};
  backend.profiles = () => new Promise((resolve) => { answer = resolve; });
  page.press("common.retry");
  await until("Retry asked again", () => profileReads().length === reads + 1);
  await settle(200);
  assert.doesNotMatch(page.text(), /onboarding\.continue|common\.loadFailed/, "Retry put the form up before its read answered");
  answer({ status: 200, body: [{ username: "kasun", plan: "free" }] });
  await until("Retry found the name and sent them on", () => page.replaced.length > 0);
  assert.deepEqual(page.replaced, ["/dashboard"]);
  assert.deepEqual(profileWrites(), []);
  page.leave();
});

// The window before the answer, which is the longer one: three asks, each up
// to the read deadline, with pauses between. Continue does not wait on the
// read — it finds the account in storage, and its own taken-check excludes
// this account's row — so a form drawn in that window writes a name and a
// language over a returning account's and reports its registration again.
test("onboarding: while the read is out there is no form to press", async () => {
  resetBackend();
  local.clear();
  signIn();
  let answer: (r: { status: number; body: unknown }) => void = () => {};
  backend.profiles = () => new Promise((resolve) => { answer = resolve; });
  const page = await openOnboarding();
  await until("the screen asked for the row", () => profileReads().length === 1);
  await settle(300);
  assert.doesNotMatch(page.text(), /onboarding\.continue/, "Continue is up before the read has said this account has no name");
  assert.doesNotMatch(page.text(), /onboarding\.(chooseUsername|namePicked)/, "the screen asks a returning account to choose a name");
  assert.match(page.text(), /common\.loading/, "the screen says nothing while it waits");
  answer({ status: 200, body: [{ username: "kasun", plan: "free" }] });
  await until("the answer sent them on", () => page.replaced.length > 0);
  assert.deepEqual(page.replaced, ["/dashboard"]);
  assert.deepEqual(profileWrites(), []);
  assert.deepEqual(suggestionsAsked(), []);
  page.leave();
});

test("onboarding, control: a confirmed empty row gets the form and a suggested name", async () => {
  resetBackend();
  local.clear();
  signIn();
  backend.profiles = () => ({ status: 200, body: [] });
  const page = await openOnboarding();
  await until("a name was suggested", () => suggestionsAsked().length > 0);
  assert.deepEqual(page.replaced, []);
  await until("a confirmed empty row got the form", () => /onboarding\.continue/.test(page.text()));
  page.leave();
});
