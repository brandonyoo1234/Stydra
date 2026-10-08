/**
 * Text that left its box on the signed-out screens of a phone.
 *
 * Measured on a production build at 320x568, 360x640 and 390x844, in all ten
 * locales, with a detector that compares every line of text against the box it
 * is drawn in. Five things stuck out, and each is pinned here by the class that
 * holds it in, because none of them is visible to a type check:
 *
 *  - A shared pack's title and cards, and the demo's own, are written by a
 *    model from a student's notes. One unbroken word — a URL, a file name, a
 *    German compound — laid the share page out 1,237px wide in a 390px window
 *    and the demo's pack 896px wide. The inherited `overflow-wrap: break-word`
 *    does not help there: it breaks a word only once its box is too narrow, and
 *    a flex or grid item is never narrower than its longest word unless the
 *    word may break `anywhere` or the item has `min-w-0`.
 *
 *  - Four headers kept the wordmark beside the mark with `truncate`, so where
 *    the row ran out the brand read "St…" (/es, /si), "S…" (/upgrade in eight
 *    locales, up to 390px) — and the homepage's, which could not shrink at
 *    all, pushed its Try button 39px past the screen's edge in Spanish at 320.
 *    Now the wordmark leaves the row whole: the mark and the word sit in a
 *    one-line-tall wrapping box, and a word that does not fit beside the mark
 *    wraps under it, out of the box.
 *
 *  - /upgrade's two nav buttons shrank past their own words, because the
 *    44px thumb floor on `.btn-ghost` replaces a flex item's automatic
 *    minimum: "Entra / r" in Portuguese, "Se connect / er" in French.
 *
 *  - The comparison table's screen-reader labels are `position: absolute`
 *    inside a box that scrolls. With no positioned ancestor they were laid out
 *    against the page, 557px across, which is how wide the homepage became for
 *    a reader who asks for reduced motion (the section's entrance animation is
 *    what had been containing them for everybody else).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const read = (rel: string) => withoutComments(src(rel));
const HOME = read("app/landing-page.tsx");
const LOCALE = read("components/LocalizedLanding.tsx");
const UPGRADE = read("app/upgrade/page.tsx");
const SHARE = read("app/share/[share_id]/SharePackView.tsx");
const TRY = read("app/try/page.tsx");

/** The class list of the nearest `<name` opening before `at`. */
function classesBefore(source: string, name: string, at: number, what: string): string[] {
  assert.ok(at >= 0, `${what}: the anchor is gone`);
  const open = source.lastIndexOf(`<${name}`, at);
  assert.ok(open >= 0, `${what}: no <${name}> before the anchor`);
  const text = tag(source, open);
  const found = /className=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(text);
  return (found?.[1] ?? found?.[2] ?? "").split(/\s+/).filter(Boolean);
}
const need = (classes: string[], wanted: string[], what: string) => {
  for (const c of wanted) assert.ok(classes.includes(c), `${what} lost \`${c}\`: ${classes.join(" ")}`);
};

// ── words with nowhere to break ──────────────────────────────────────────────

test("a shared pack's title and both faces of its cards break a word that is wider than the phone", () => {
  const h1 = classesBefore(SHARE, "h1", SHARE.indexOf("{packTitle}</h1>"), "the shared pack's title");
  need(h1, ["wrap-anywhere"], "the shared pack's title");
  // The title's column is a flex item beside the Share button: without
  // `min-w-0` it is as wide as the title wants and the button leaves the screen.
  const column = classesBefore(SHARE, "div", SHARE.lastIndexOf("<p", SHARE.indexOf("{packTitle}</h1>")), "the title's column");
  need(column, ["min-w-0"], "the title's column");

  for (const [side, anchor] of [["question", "<ModelProse text={question} /></p>"], ["answer", "<ModelProse text={answer} /></p>"]] as const) {
    need(classesBefore(SHARE, "p", SHARE.indexOf(anchor), `the shared card's ${side}`), ["wrap-anywhere"], `the shared card's ${side}`);
  }
});

test("the demo's pack title and its cards break a word that is wider than the phone", () => {
  const h2 = classesBefore(TRY, "h2", TRY.indexOf('{title || t("growth.try.buildingTitle")}'), "the demo pack's title");
  need(h2, ["min-w-0", "wrap-anywhere"], "the demo pack's title");
  need(classesBefore(TRY, "p", TRY.indexOf("{card.question}"), "the demo card's question"), ["min-w-0", "wrap-anywhere"], "the demo card's question");
  need(classesBefore(TRY, "p", TRY.indexOf("{card.answer}"), "the demo card's answer"), ["wrap-anywhere"], "the demo card's answer");
});

// ── the wordmark ─────────────────────────────────────────────────────────────

const HEADERS: { name: string; source: string; logo: string; height: string; floor: string }[] = [
  { name: "the homepage", source: HOME, logo: "<NavLogo size={30} eager />", height: "h-[30px]", floor: "min-w-[30px]" },
  { name: "a locale's landing page", source: LOCALE, logo: "<NavLogo size={32} eager />", height: "h-[32px]", floor: "min-w-[32px]" },
  { name: "/upgrade", source: UPGRADE, logo: "<NavLogo size={36} />", height: "h-[36px]", floor: "min-w-[36px]" },
  { name: "a shared pack", source: SHARE, logo: "<NavLogo size={40} />", height: "h-[40px]", floor: "min-w-[40px]" },
];

for (const { name, source, logo, height, floor } of HEADERS) {
  test(`${name}'s header drops the wordmark whole instead of cutting it or pushing the row off the screen`, () => {
    const at = source.indexOf(logo);
    assert.ok(at >= 0 && source.indexOf(logo, at + 1) === -1, `${name}: expected one ${logo}`);

    // The box the mark and the word share: exactly the mark tall, wrapping, and
    // clipped, so a word that wraps under the mark is not drawn.
    const box = classesBefore(source, "span", at, `${name}'s brand box`);
    need(box, ["flex", "flex-wrap", "overflow-hidden", "min-w-0", height], `${name}'s brand box`);

    // The word itself never breaks and is never cut with an ellipsis.
    const wordAt = source.indexOf("Stydra", at + logo.length);
    const word = classesBefore(source, "span", wordAt, `${name}'s wordmark`);
    need(word, ["whitespace-nowrap"], `${name}'s wordmark`);
    assert.ok(!word.includes("truncate"), `${name}'s wordmark is cut with an ellipsis again: "St…" is not the brand`);

    // The link may shrink, which is what makes the word wrap, but never below
    // the mark; and the hit area's ::after is on the link, outside the clip.
    const linkName = source === LOCALE ? "LangLink" : "Link";
    const link = classesBefore(source, linkName, source.lastIndexOf("<span", at), `${name}'s brand link`);
    need(link, ["flex", floor], `${name}'s brand link`);
    assert.ok(!link.includes("shrink-0"), `${name}'s brand link cannot shrink, so the row it is in overflows instead`);
    assert.ok(!link.includes("overflow-hidden"), `${name}'s brand link clips its own hit area`);
  });
}

test("the homepage's brand link is the one w44 measured: it shrinks at every width and keeps its hit area", () => {
  // The homepage's header was fixed twice, on two branches. The one that was
  // measured in es/fr/ja/de/si at 320 (tests/landing-first-paint.test.ts) lets
  // the link shrink at every width and reserves the word's box, so that is the
  // one kept; this file only holds the homepage to the shape the other three
  // headers share, plus the link's hit area.
  const at = HOME.indexOf("<NavLogo size={30} eager />");
  const link = classesBefore(HOME, "Link", HOME.lastIndexOf("<span", at), "the homepage's brand link");
  need(link, ["shrink", "tap", "tap-tall", "relative"], "the homepage's brand link");
});

test("/upgrade's two nav buttons wrap between words and never inside one", () => {
  // `.btn-ghost` carries `min-width: 44px` for the thumb, and an explicit
  // min-width replaces a flex item's automatic one, which is its longest word.
  // So beside each other at 320px the buttons shrank past their own words and
  // the inherited `overflow-wrap` cut them: "Entra / r", "Se connect / er".
  for (const [what, href] of [["Sign in", 'href={signInHref("/upgrade")}'], ["Sign up", 'href={signupPath("/upgrade")}']] as const) {
    const at = UPGRADE.indexOf(href);
    need(classesBefore(UPGRADE, "Link", at + 1, `/upgrade's ${what} button`), ["btn-ghost", "min-w-min"], `/upgrade's ${what} button`);
  }
});

// ── one line, and room for the wordmark (w45) ────────────────────────────────
//
// Measured on a production build with a touch screen emulated, ten languages
// at 320, 360, 375, 390 and 412 px. Before: /upgrade's two buttons were two
// lines each (51.6 px, the bar 83.6 instead of 76, the wordmark gone) in
// es/fr/de at every width, pt/hi up to 375 and si up to 390; a shared pack's
// button was two lines in German at 320; the wordmark was out of the locale
// landing's bar in Spanish at 320 and in Sinhala at 320 and 360. After: one
// line everywhere from 360 on /upgrade, one line and the wordmark on a shared
// pack in all fifty cells, the wordmark on /es at 320 and /si at 360, and no
// sideways scroll in any of the 145 cells. Each class below is one of those
// results; none is visible to a type check.

test("/upgrade's two nav buttons stay on one line from 360 px, and only from there", () => {
  for (const [what, href] of [["Sign in", 'href={signInHref("/upgrade")}'], ["Sign up", 'href={signupPath("/upgrade")}']] as const) {
    const classes = classesBefore(UPGRADE, "Link", UPGRADE.indexOf(href) + 1, `/upgrade's ${what} button`);
    // `min-[360px]:` and not bare: at 320 the two labels side by side are wider
    // than the screen in Spanish, French and German, and a button that cannot
    // wrap there makes the whole page scroll sideways.
    need(classes, ["min-[360px]:whitespace-nowrap"], `/upgrade's ${what} button`);
    assert.ok(!classes.includes("whitespace-nowrap"), `/upgrade's ${what} button cannot wrap at 320 px, where es, fr and de do not fit on one line`);
    // The 8 px each button gives back on a phone is the wordmark's room in
    // es at 412, pt and hi at 375 and si at 390.
    need(classes, ["px-4", "max-sm:px-3"], `/upgrade's ${what} button`);
  }
  // The signed-in header is one short link and was not part of this.
  const dash = classesBefore(UPGRADE, "Link", UPGRADE.indexOf('href="/dashboard" className="btn-ghost') + 1, "/upgrade's signed-in link");
  assert.deepEqual(dash, ["btn-ghost", "px-4", "py-2", "text-sm"]);
});

test("a shared pack's header gives the button room for German at 320 px", () => {
  const brandAt = SHARE.indexOf("<NavLogo size={40} />");
  const nav = classesBefore(SHARE, "nav", brandAt, "a shared pack's nav");
  need(nav, ["px-4", "sm:px-6", "justify-between"], "a shared pack's nav");
  assert.ok(!nav.includes("px-6"), "a shared pack's nav is 24 px in from each side on a phone again: 'Kostenlos registrieren' wraps at 320");

  // 16 px at the sides left the wordmark 0.2 px short of fitting beside the
  // German button at 320; 12 px inside the button below 360 is what clears it.
  const button = classesBefore(SHARE, "Link", SHARE.indexOf('fpText("share.signUpFree")'), "a shared pack's Sign up button");
  need(button, ["btn-glow", "px-4", "max-[359px]:px-3"], "a shared pack's Sign up button");
});

test("a locale landing's header keeps the wordmark's room at 320 and 360 px, and the login link a thumb wide", () => {
  const brandAt = LOCALE.indexOf("<NavLogo size={32} eager />");
  const row = classesBefore(LOCALE, "div", brandAt, "a locale landing's nav row");
  need(row, ["px-4", "sm:px-6", "justify-between"], "a locale landing's nav row");
  assert.ok(!row.includes("px-5"), "a locale landing's nav row is 20 px in from each side on a phone again");

  const login = classesBefore(LOCALE, "LangLink", LOCALE.indexOf("{L.nav.login}"), "a locale landing's login link");
  need(login, ["px-1", "min-[360px]:px-2", "sm:px-3", "whitespace-nowrap"], "a locale landing's login link");
  assert.ok(!login.includes("px-3") && !login.includes("px-2"), `a locale landing's login link is wide on a phone again: ${login.join(" ")}`);
  // 登录 is 28 px of text: with 4 px at each side it would be a 36 px target.
  need(login, ["min-w-11", "text-center", "py-3"], "a locale landing's login link");
});

// ── the comparison table ─────────────────────────────────────────────────────

test("the comparison table's scroll box contains the screen-reader labels inside it", () => {
  const at = HOME.indexOf('<table className="w-full min-w-[560px] text-sm">');
  const box = classesBefore(HOME, "div", at, "the comparison table's scroll box");
  need(box, ["overflow-x-auto", "relative"], "the comparison table's scroll box");
});
