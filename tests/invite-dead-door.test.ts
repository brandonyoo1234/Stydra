/**
 * A dead or expired invite offers a signed-out classmate the free generator.
 *
 * The screen for a link that is over ended in one control, and for a reader
 * with no account it was "Back to home". That reader tapped an invite because
 * they wanted to study. A shared pack hands the same reader "Make my own pack,
 * free" and the no-account generator; an invite handed them the front page.
 *
 * What is pinned here:
 *
 *   1. `failureDoors`, the rule the screen runs: the door is drawn for a reader
 *      who is not signed in and for nobody else, and exactly one control is the
 *      bright one in each of the four states.
 *   2. The server's HTML for a 404 and a 410, rendered: the link is in it, goes
 *      to /try tagged `invite_dead`, carries its first-paint mark, sits above
 *      "Back to home", and is the only bright button.
 *   3. The word is the shared pack's own key, listed in the invitation's
 *      first-paint table and written in every locale's row, so a Korean reader
 *      reads it in Korean before the JavaScript arrives.
 *   4. The source: the view draws what the rule says and nothing else decides.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { withoutComments } from "./strip-comments";
import { DEAD_INVITE_TRY, failureDoors, type InviteInitial } from "../app/invite/[token]/first-paint";
import { INVITE_FIRST_PAINT_KEYS, inviteFirstPaintTable } from "../lib/i18n/first-paint-script";
import { DEFAULT_LOCALE, LOCALES, loadDictionary, translate } from "../lib/i18n";
import { needsSession } from "../lib/protected-routes";

const ROOT = join(import.meta.dirname, "..");
const VIEW = withoutComments(readFileSync(join(ROOT, "app/invite/[token]/InviteView.tsx"), "utf8"));
const SHARE = withoutComments(readFileSync(join(ROOT, "app/share/[share_id]/SharePackView.tsx"), "utf8"));

const KEY = "share.ctaButton";

/** The screen as the server sends it, in English: the production HTML. */
async function render(initial: InviteInitial): Promise<string> {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const View = (await import("../app/invite/[token]/InviteView")).default as ComponentType<{ token: string; initial: InviteInitial }>;
  const { LanguageProvider } = await import("../app/language-provider");
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  return workAsyncStorage.run({ route: "/invite/[token]", forceStatic: false } as never, () =>
    workUnitAsyncStorage.run({ type: "prerender-legacy" } as never, () =>
      renderToString(
        createElement(AppRouterContext.Provider, { value: router as never },
          createElement(LanguageProvider, null, createElement(View, { token: "tok", initial }))),
      ),
    ),
  );
}

type Control = { tag: string; href: string | null; cls: string; fp: string | null; text: string };

/** Every link and button inside <main>, in the order a reader meets them. */
function controls(html: string): Control[] {
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
  return [...main.matchAll(/<(a|button)(\s[^>]*)?>([\s\S]*?)<\/\1>/g)].map((m) => ({
    tag: m[1],
    href: attr(m[2] ?? "", "href")?.replace(/&amp;/g, "&") ?? null,
    cls: (attr(m[2] ?? "", "class") ?? "").replace(/&amp;/g, "&"),
    fp: attr(m[2] ?? "", "data-fp"),
    text: m[3].replace(/<[^>]+>/g, "").trim(),
  }));
}

const bright = (c: Control) => /(^|\s)btn-glow(\s|$)/.test(c.cls);

test("the door goes to the generator that needs no account, tagged as a dead invite", () => {
  const url = new URL(DEAD_INVITE_TRY, "https://stydra.xyz");
  assert.equal(url.pathname, "/try");
  assert.equal(url.searchParams.get("utm_source"), "share");
  assert.equal(url.searchParams.get("utm_medium"), "invite_dead");
  assert.ok(!needsSession(url.pathname), "the door is a route the gate bounces to a sign-in form");
  // A different tag from the shared pack's, so the two arrivals can be told apart.
  assert.match(SHARE, /const SIGNED_OUT_CTA = "\/try\?utm_source=share&utm_medium=pack";/);
});

test("a reader with no account is offered it, a signed-in reader is not, and one control is bright", () => {
  // A link that is over, nobody signed in: make my own is the bright one.
  assert.deepEqual(failureDoors({ signedIn: false, retryable: false }), { make: true, bright: "make" });
  // A failure of ours: the retry stays first and bright, the door is outlined.
  assert.deepEqual(failureDoors({ signedIn: false, retryable: true }), { make: true, bright: "retry" });
  // Signed in: only the dashboard, as it was.
  assert.deepEqual(failureDoors({ signedIn: true, retryable: false }), { make: false, bright: "exit" });
  assert.deepEqual(failureDoors({ signedIn: true, retryable: true }), { make: false, bright: "retry" });
});

test("the bright control is always one that is drawn", () => {
  for (const signedIn of [false, true]) {
    for (const retryable of [false, true]) {
      const d = failureDoors({ signedIn, retryable });
      if (d.bright === "retry") assert.ok(retryable, "a retry that is not drawn was made the bright control");
      if (d.bright === "make") assert.ok(d.make, "a door that is not drawn was made the bright control");
    }
  }
});

for (const httpStatus of [404, 410] as const) {
  test(`the server HTML for a ${httpStatus} holds the door above "Back to home", and it is the one bright button`, async () => {
    await loadDictionary(DEFAULT_LOCALE);
    const found = controls(await render({ status: "refused", httpStatus }));
    assert.deepEqual(
      found.map((c) => [c.tag, c.href, c.fp, c.text]),
      [
        ["a", DEAD_INVITE_TRY, KEY, translate(DEFAULT_LOCALE, KEY)],
        ["a", "/", "common.backHome", translate(DEFAULT_LOCALE, "common.backHome")],
      ],
    );
    assert.deepEqual(found.map(bright), [true, false], "the bright button is not the door alone");
    assert.match(found[1].cls, /(^|\s)btn-ghost(\s|$)/, "the way home lost its outline");
    // Hidden for a reader the storage says is signed in, before anybody has
    // asked: the server cannot know, the mark on <html> can.
    assert.match(found[0].cls, /\[html\[data-auth=in\]_&\]:hidden/);
    assert.doesNotMatch(found[1].cls, /data-auth/, "the way home is hidden from somebody");
  });
}

test("a live invitation is not offered the door", async () => {
  const html = await render({ status: "ok", title: "Cell biology basics", cardCount: 12, previewCards: [{ question: "What is a cell?", answer: "The basic unit of life." }] });
  assert.doesNotMatch(html, /invite_dead/);
  assert.doesNotMatch(html, new RegExp(`data-fp="${KEY.replace(".", "\\.")}"`));
});

test("the word is the shared pack's own, and every locale's first paint has it", async () => {
  assert.match(SHARE, /href=\{SIGNED_OUT_CTA\}[^>]*\{\.\.\.fpText\("share\.ctaButton"\)\}/, "the shared pack's closing button reads another key now");
  assert.ok((INVITE_FIRST_PAINT_KEYS as readonly string[]).includes(KEY), "the invitation's first-paint table does not carry the door's word");
  const at = (INVITE_FIRST_PAINT_KEYS as readonly string[]).indexOf(KEY);
  const table = await inviteFirstPaintTable({});
  const english = translate(DEFAULT_LOCALE, KEY);
  assert.equal(english, "Make my own pack — free");
  for (const locale of LOCALES) {
    if (locale === DEFAULT_LOCALE) continue;
    const word = table[locale][at];
    assert.equal(typeof word, "string", `${locale}: the door would stay English at first paint`);
    assert.equal(word, translate(locale, KEY), `${locale}: first paint and the page disagree`);
    assert.notEqual(word, english, `${locale}: the door is untranslated`);
  }
});

test("the view draws what the rule says", () => {
  assert.match(VIEW, /const doors = failureDoors\(\{ signedIn, retryable: failure\?\.retryable === true \}\);/);
  // Retry, then the door, then the way out: source order is screen order.
  const retry = VIEW.indexOf('t("common.retry")');
  const make = VIEW.indexOf("href={DEAD_INVITE_TRY}");
  const exit = VIEW.indexOf("href={backToAppHref(signedIn)}");
  assert.ok(retry > 0 && retry < make && make < exit, "the three controls are out of order");
  assert.match(
    VIEW,
    /\{doors\.make && \(\s*<Link href=\{DEAD_INVITE_TRY\}\s*className=\{`\$\{doors\.bright === "make" \? "btn-glow" : "btn-ghost"\}[^`]*\$\{makeGuess\}`\}\s*\{\.\.\.fpText\("share\.ctaButton"\)\}>\s*\{t\("share\.ctaButton"\)\}/,
    "the door is not drawn from the rule, or lost its mark",
  );
  assert.match(VIEW, /className=\{`\$\{doors\.bright === "exit" \? "btn-glow" : "btn-ghost"\}/, "the way out decides its own brightness");
  // The failure card names btn-glow three times, each behind the rule or the
  // retry's own condition, and the tagged address is written once, in the rule's file.
  const card = VIEW.slice(VIEW.indexOf("{errorKey && failure ? ("), VIEW.indexOf(") : invite ? ("));
  assert.equal(card.match(/btn-glow/g)?.length, 3);
  assert.doesNotMatch(VIEW, /utm_medium=invite_dead/, "the address is written a second time in the view");
  // Before anybody has asked who is reading, the storage's guess hides it;
  // while a signed-in guess is being checked, it is not drawn at all.
  assert.match(VIEW, /const makeGuess = hinted === null \? "\[html\[data-auth=in\]_&\]:hidden" : reader === null \? "hidden" : "";/);
});
