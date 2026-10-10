import { DEFAULT_LOCALE, LOCALES, LOCALE_NAMES, type Locale } from "./config";
import { SITE_ORIGIN } from "../public-pages";
import { INTENT_PARAM } from "../auth-intent";
import { loadDictionary, translate, type Dictionary } from "./index";
import de from "./dictionaries/de";
import en from "./dictionaries/en";
import es from "./dictionaries/es";
import fr from "./dictionaries/fr";
import hi from "./dictionaries/hi";
import ja from "./dictionaries/ja";
import ko from "./dictionaries/ko";
import pt from "./dictionaries/pt";
import si from "./dictionaries/si";
import zh from "./dictionaries/zh";
import { SINHALA_FALLBACK_FAMILY, SINHALA_SYSTEM_FAMILY } from "./sinhala-fonts";
import {
  FP_GLOBAL,
  FP_LABEL_ATTR,
  FP_LANG_ATTR,
  FP_PLACEHOLDER_ATTR,
  FP_SPLIT_ATTR,
  FP_SPLIT_PATTERN,
  FP_TEXT_ATTR,
  languageButtonLabel,
} from "./first-paint";

/**
 * The script that writes the reader's language into /auth's prerendered form
 * before the JavaScript arrives. ./first-paint.ts says why, and how the page
 * marks the words.
 *
 * Server-only: the table holds every locale's copy of these strings, so it is
 * built from the dictionaries here and inlined into the HTML by
 * app/auth/layout.tsx. The client bundle never carries it.
 *
 * The dictionaries are imported statically, not through `loadDictionary`, so
 * the table is built synchronously. The layout wraps the script in its own
 * Suspense boundary; app/auth/layout.tsx says why that matters for how soon
 * the form paints.
 */
const DICTIONARIES: Record<Locale, Dictionary> = { en, es, fr, pt, de, hi, zh, ja, ko, si };

/**
 * Every key the prerendered form marks. The HTML is rendered once, as a
 * signed-out sign-up visit, so only these words are ever in it.
 * tests/auth-first-paint.test.ts renders the page and fails if a translated
 * word in the form is unmarked, or if a key here is marked nowhere.
 *
 * It costs bytes for every reader, English included: each key's string in
 * nine languages.
 *
 * The last five are outside the form: the language button's name, and the
 * line under the form for a reader in an app's browser. That line is the
 * largest text on the first screen, so it was the page's LCP, in English for
 * every reader until hydration.
 */
export const AUTH_FIRST_PAINT_KEYS = [
  "auth.createAccount",
  "auth.signupSubtitle",
  "growth.auth.google",
  "growth.auth.orEmail",
  "auth.email",
  "auth.emailPlaceholder",
  "auth.password",
  "auth.passwordPlaceholder",
  "auth.show",
  "auth.signup",
  "auth.agree",
  "auth.termsOfService",
  "auth.privacyPolicy",
  "auth.haveAccount",
  "common.loading",
  "nav.language",
  "growth.webview.heading",
  "growth.webview.short",
  "growth.webview.copyLink",
  "common.dismiss",
] as const;

type Key = (typeof AUTH_FIRST_PAINT_KEYS)[number];

/** The host the in-app browser line names, as components/BrowserHint.tsx fills it. */
const SITE_HOST = new URL(SITE_ORIGIN).host;

/**
 * Keys whose element shows more than the dictionary's string: the page fills
 * it in, so the table holds it filled in the same way.
 */
const FORMAT: Partial<Record<Key, (value: string, locale: Locale) => string>> = {
  "growth.webview.short": (value) => value.replace(/\{host\}/g, SITE_HOST),
  "nav.language": (value, locale) => languageButtonLabel(value, LOCALE_NAMES[locale]),
};

/**
 * What the page shows for `key` in `locale`, given the dictionary's `value`.
 * The same thing the table holds, so tests can hold the page to it.
 */
export function authFirstPaintWord(key: string, value: string, locale: Locale): string {
  const format = FORMAT[key as Key];
  return format ? format(value, locale) : value;
}

/** Reads a key from one dictionary, and nothing else. No English fallback. */
function lookup(dictionary: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>(
    (node, part) => (node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined),
    dictionary,
  );
}

/** The placeholders of a split sentence, in order: "{terms},{privacy}". */
function placeholderOrder(s: string, pattern: RegExp = FP_SPLIT_PATTERN): string {
  return (s.match(new RegExp(pattern.source, "g")) ?? []).join(",");
}

/**
 * One locale's strings, in the order of AUTH_FIRST_PAINT_KEYS.
 *
 * An entry is null when the script must leave the English there:
 *  - the key is missing or is not a plain string;
 *  - a split sentence's placeholders are in a different order from English's.
 *    The links are fixed in the English order, so it would put the wrong link
 *    text in the reader's order.
 *  - a string the page fills in still has a `{placeholder}` after filling:
 *    the translation names one the page does not send.
 */
export function authFirstPaintRow(dictionary: unknown, english: unknown, locale: Locale): Array<string | null> {
  return AUTH_FIRST_PAINT_KEYS.map((key) => {
    const value = lookup(dictionary, key);
    if (typeof value !== "string") return null;
    const source = lookup(english, key);
    if (typeof source === "string" && placeholderOrder(value) !== placeholderOrder(source)) return null;
    if (!FORMAT[key]) return value;
    const word = authFirstPaintWord(key, value, locale);
    return /\{\w+\}/.test(word) ? null : word;
  });
}

/** Every locale's row. English has none; the HTML is already English. */
export function authFirstPaintTable(): Record<string, Array<string | null>> {
  const table: Record<string, Array<string | null>> = {};
  for (const locale of LOCALES) {
    if (locale === DEFAULT_LOCALE) continue;
    table[locale] = authFirstPaintRow(DICTIONARIES[locale], DICTIONARIES[DEFAULT_LOCALE], locale);
  }
  return table;
}

/**
 * Set on <html> by the script, from the rewrite until the page's `load` event,
 * for readers whose script has a web font: Sinhala (127 KB) and Devanagari
 * (121 KB), one variable file each.
 *
 * Before this script, those words first appeared at hydration, after `load`,
 * so the file came after the JavaScript. Written at first paint, they sent the
 * browser for it at once, at a higher priority than every script: on Slow 4G a
 * Sinhala reader's form hydrated 1.25 s later and `load` came 4.5 s later. The
 * rule below draws the words in a system face meanwhile, as `font-display:
 * swap` did anyway until the file arrived, and the file is asked for when the
 * attribute goes.
 */
export const FP_FONT_ATTR = "data-fp-font";

/** The locales whose web font waits, and the stack they read in meanwhile. */
const FONT_WAIT: Record<string, string> = {
  // The system face, first as the copy of it that is resized to the room Noto
  // will take (globals.css defines it; lib/i18n/sinhala-fonts.ts says how),
  // then under its own name, which is what Chrome's lookup returned on Apple
  // platforms anyway.
  //
  // The resized copy is what the stack falls back to once the attribute goes
  // and Noto is still on its way, so the words keep one width from the first
  // paint to the web font. With only the plain name here they were drawn about
  // 40% narrower while the attribute was set: on `/` at 360 px the Sinhala
  // heading was three lines until `load` and five after it, and the hero's
  // buttons dropped 83 px, a layout shift of 0.13. Both are local() faces, so
  // neither is a request.
  si: `var(--font-geist-sans), "${SINHALA_FALLBACK_FAMILY}", "${SINHALA_SYSTEM_FAMILY}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
  hi: `var(--font-geist-sans), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
};

/**
 * The stylesheet for FP_FONT_ATTR. It outranks globals.css's
 * `html[data-lang="si"] body` and `.font-display` rules by one attribute.
 */
export function authFirstPaintStyle(): string {
  return Object.entries(FONT_WAIT)
    .map(([locale, stack]) => {
      const root = `html[${FP_FONT_ATTR}][data-lang="${locale}"]`;
      return `${root} body,${root} .font-display{font-family:${stack}}`;
    })
    .join("");
}

/** JSON that is safe inside an inline <script>, whatever the translators wrote. */
function inlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/[<]/g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * The script. It reads `data-lang`, which lib/i18n/pre-hydration.ts has
 * already set in the head, and does nothing for English or for a language
 * with no row.
 *
 * Written in ES5 by hand, like pre-hydration.ts, because it ships as source
 * and nothing transpiles it. The whole body is in a try, so a failure leaves
 * the English, which is the page as it was.
 *
 * Every write is recorded with what was there before, and `settle`, left on
 * `window[FP_GLOBAL]`, puts the English back if the page turns out not to be
 * in the language written. `settleFirstPaint` in ./first-paint.ts says when.
 */
export function authFirstPaintScript(
  table: Record<string, Array<string | null>>,
  login: Record<string, Array<string | null>> = authLoginFirstPaintTable(),
): string {
  return firstPaintScript(table, AUTH_FIRST_PAINT_KEYS, FP_SPLIT_PATTERN, login);
}

/* ── /auth, as the login form ────────────────────────────────────────── */

/**
 * The static form is the sign-up form, and lib/auth-prepaint.ts shows it
 * before React only to a visit that asked for sign-up. Everybody else, a bare
 * /auth and every /auth?redirect=…, which is what a signed-out student is
 * bounced through, read "Loading…" until the page's JavaScript had arrived
 * and run.
 *
 * Three words are all that separate the two forms in the HTML: the heading,
 * the line under it and the button. Each sign-up key here is paired with the
 * login key the page renders in its place (app/auth/page.tsx), in this order.
 */
export const AUTH_LOGIN_REMAP = [
  ["auth.createAccount", "auth.welcomeBack"],
  ["auth.signupSubtitle", "auth.subtitle"],
  ["auth.signup", "auth.login"],
] as const;

/**
 * What the script sets on <html> once the form's words are the login form's.
 * The attribute is lib/auth-prepaint.ts's `data-auth-early`, which that
 * module sets to "signup"; tests/auth-first-paint.test.ts holds the two to
 * one name.
 */
export const AUTH_EARLY_ATTR = "data-auth-early";
export const AUTH_EARLY_LOGIN = "login";
/**
 * The property of `window[FP_GLOBAL]` holding the reader's login words by
 * their login key, once the form has been shown as the login form.
 * app/auth/page.tsx reads it by this name; the test holds the two together.
 */
export const AUTH_LOGIN_HELD = "login";

/**
 * The two words the login form has that the static form has nowhere:
 * "Forgot password?" under the password box and the second button, which on
 * a login visit is "Sign up". React adds both once it has read the address,
 * and until the reader's dictionary had loaded they were English beside a
 * heading, a line and a Log in button already in the reader's language: up to
 * ten seconds of it on a slow phone.
 *
 * There is no element for the script to write them into, so it only leaves
 * them with the other three, by these keys, for the page to render.
 */
export const AUTH_LOGIN_ADDED = ["auth.forgotPassword", "auth.signup"] as const;

/**
 * Every locale's login words, in the order of AUTH_LOGIN_REMAP and then of
 * AUTH_LOGIN_ADDED. English has a row here, unlike the table above: the
 * HTML's words are the sign-up form's in every language, English included.
 * Null where a locale has no such string; the script then writes the English
 * login word, never the sign-up one, and holds no added word at all, so the
 * page asks `t` for it as it did.
 */
export function authLoginFirstPaintTable(): Record<string, Array<string | null>> {
  const table: Record<string, Array<string | null>> = {};
  for (const locale of LOCALES) {
    table[locale] = [...AUTH_LOGIN_REMAP.map(([, key]) => key), ...AUTH_LOGIN_ADDED].map((key) => {
      const value = lookup(DICTIONARIES[locale], key);
      return typeof value === "string" && !/\{\w+\}/.test(value) ? value : null;
    });
  }
  return table;
}

/**
 * The rules that show the static form to a login visit, once the script
 * above has made it the login form. app/auth/layout.tsx sends them with the
 * script, after the page, so the page's own boundary is the bytes it was.
 *
 * - The form, and not the "Loading…" line, on the same two terms as sign-up:
 *   storage holds no token (`data-auth="out"`), and the script has said the
 *   address is a login visit carrying no sign-in.
 * - Not "Already have an account? Log in" under it, which only the sign-up
 *   form has. The paragraph is found by its button's mark, so the page's HTML
 *   carries nothing new.
 * - Room for "Forgot password?", which only the login form has and React adds
 *   under the password box at hydration. Without it the Log in button moved
 *   down by that line when React arrived, under a thumb already on its way,
 *   and the line that took its place sends a reset email. The room is a
 *   blank line set as that button is (`mt-2 text-xs`, an inline block), and
 *   it goes the moment the real one is there.
 * - Room for the second button, "Sign up", which React adds beside Log in on
 *   a wide screen and under it on a phone. Without it Log in was the whole
 *   row until React arrived and half of it after, so a press on its right
 *   half, or on the line under it on a phone, landed on Sign up with the
 *   form filled in. The room is an empty box sized as a button is
 *   (`flex-1 px-5 py-3 text-sm`, `.btn-ghost`'s border and line height, and
 *   its 44px floor under a thumb), and it too goes when the button is there.
 *
 * All of them need `:has`, and so does the first: `:has(body)` on the root
 * is true wherever `:has` is understood and drops the whole rule where it is
 * not. A browser without it would show the form with neither room kept, so
 * it keeps the "Loading…" line it had.
 *
 * Every rule ends in `[data-auth-prepaint="form"]`, which React removes once
 * it knows who is reading, so none of them outlives the static form.
 */
export function authLoginFirstPaintStyle(): string {
  const root = `html[data-auth="out"][${AUTH_EARLY_ATTR}="${AUTH_EARLY_LOGIN}"]:has(body)`;
  const form = `${root} [data-auth-prepaint="form"]`;
  const have = `[${FP_TEXT_ATTR}="auth.haveAccount"]`;
  const second = `${form} div:has(>button[type="submit"]):not(:has(>button[type="button"]))::after`;
  return [
    `${form}{display:block}`,
    `${root} [data-auth-prepaint="wait"]{display:none}`,
    `${form} p:has(>${have}){display:none}`,
    `${form} form>div:has(#password):not(:has(>button))::after{content:"\\a0";display:inline-block;margin-top:.5rem;font-size:.75rem;line-height:1rem}`,
    `${second}{content:"\\a0";flex:1 1 0%;padding:.75rem 1.25rem;border:1px solid transparent;font-size:.875rem;line-height:1.2}`,
    `@media (pointer:coarse){${second}{min-height:44px}}`,
  ].join("");
}

/**
 * The script for a table whose rows are in the order of `keys`. `split` is
 * the holes an `fpSplit` sentence on that page is cut around.
 */
function firstPaintScript(
  table: Record<string, Array<string | null>>,
  keys: readonly string[],
  split: RegExp = FP_SPLIT_PATTERN,
  login?: Record<string, Array<string | null>>,
): string {
  const T = inlineJson(table);
  const K = inlineJson(keys);
  const t = JSON.stringify(FP_TEXT_ATTR);
  const ph = JSON.stringify(FP_PLACEHOLDER_ATTR);
  const la = JSON.stringify(FP_LABEL_ATTR);
  const lg = JSON.stringify(FP_LANG_ATTR);
  const sp = JSON.stringify(FP_SPLIT_ATTR);
  const fa = JSON.stringify(FP_FONT_ATTR);
  const G = JSON.stringify(FP_GLOBAL);
  const F = inlineJson(Object.keys(FONT_WAIT));
  // Without the capture group: the text parts only, which are the spans.
  const cut = new RegExp(split.source.replace(/^\(|\)$/g, "")).toString();
  // Only /auth's script has a login form to make: no other page's script
  // carries any of this.
  const J = JSON.stringify;
  const own = "Object.prototype.hasOwnProperty.call";
  const loginHead = login
    ? // lo: this visit is a login visit that carries no sign-in. The same test
      // as lib/auth-prepaint.ts's script, which shows the form to a sign-up
      // visit, with the one difference that makes it the other visit; and in a
      // try of its own, so an address that cannot be read is a visit that
      // waits for React, as all of these did, with its words still written.
      `var L=${inlineJson(login)},R=${inlineJson(AUTH_LOGIN_REMAP.map(([key]) => key))},N=${inlineJson(AUTH_LOGIN_REMAP.map(([, key]) => key))},A=${inlineJson(AUTH_LOGIN_ADDED)},X={},P={},lo=false,z=0,y;` +
      "try{var q=new URLSearchParams(location.search),h=location.hash," +
      'u=new URLSearchParams(h.charAt(0)==="#"?h.slice(1):h);' +
      `lo=q.get(${J(INTENT_PARAM)})!=="signup"&&!q.has("code")&&!u.get("access_token")&&!u.has("error_description");}catch(x){lo=false;}` +
      // X[sign-up key] = [the English login word, the reader's]. A locale with
      // no word of its own reads the English one; with no English one there
      // is no login form to show.
      `if(lo){y=${own}(L,g)?L[g]:[];for(i=0;i<R.length;i++){if(typeof L[${J(DEFAULT_LOCALE)}][i]!=="string"){lo=false;break;}` +
      `X[R[i]]=[L[${J(DEFAULT_LOCALE)}][i],typeof y[i]==="string"?y[i]:L[${J(DEFAULT_LOCALE)}][i]];P[N[i]]=X[R[i]][1];}` +
      // The words the login form adds, after the three in the reader's row.
      // Only the reader's own: with none, the page's `t` says the English.
      `for(i=0;lo&&i<A.length;i++)if(typeof y[R.length+i]==="string")P[A[i]]=y[R.length+i];}`
    : "";
  // The login word in place of the sign-up one. English first and unrecorded,
  // then the reader's through put(): what settle() puts back for a reader
  // whose dictionary never arrives is then "Welcome back", not the sign-up
  // form's heading.
  const loginWord = login ? `if(lo&&${own}(X,k)){e.textContent=X[k][0];put(e,null,X[k][1]);z++;continue;}` : "";
  // P is the reader's login words by the login key, the three written here
  // and the two of AUTH_LOGIN_ADDED, left beside settle for the page
  // (app/auth/page.tsx). React renders a login visit's
  // heading, line and button afresh once it has read the address, and until
  // the reader's dictionary has loaded that render is English: without these
  // a Sinhala reader's login form went English and back about a second
  // later, moving the Log in button up 36 px and down again as it did.
  // Last, after every word on the page is written: the password box says
  // which password it wants, and only then is the form shown. Three swaps or
  // the form stays hidden, so no frame of it reads "Create your account".
  const loginShow = login
    ? `if(lo&&z===R.length){y=d.getElementById("password");if(y)y.setAttribute("autocomplete","current-password");` +
      `window[${G}].${AUTH_LOGIN_HELD}=P;d.documentElement.setAttribute(${J(AUTH_EARLY_ATTR)},${J(AUTH_EARLY_LOGIN)});}`
    : "";
  return [
    "(function(){try{",
    `var T=${T},K=${K},d=document,g=d.documentElement.getAttribute("data-lang"),i,k;`,
    loginHead,
    // English, or a language with no row: nothing to write, unless this is
    // /auth's login visit, whose three words are written in every language.
    `var H=${own}(T,g);`,
    login ? "if(!H&&!lo)return;" : "if(!H)return;",
    "var r=H?T[g]:[],m={},W=[],j,n,e,v,p,s,c;",
    // put(element, attribute, or null for the text, word): writes it and
    // records [element, attribute, what was there, what was written].
    "function put(e,a,v){var o=a?e.getAttribute(a):e.textContent;if(o===v)return;W.push([e,a,o,v]);if(a)e.setAttribute(a,v);else e.textContent=v;}",
    // settle(language): the page is in that language. For any other than the
    // one written, what was there goes back wherever the script's word still
    // is. Text goes back into the element's one text node, which is React's
    // own after hydration; a textContent write would swap in a node React
    // does not know, and its later updates would miss the screen.
    `window[${G}]={settle:function(l){var x=W,k,q,o,f;W=[];if(l===g)return;`,
    "for(k=x.length-1;k>=0;k--){q=x[k];o=q[1]?q[0].getAttribute(q[1]):q[0].textContent;if(o!==q[3])continue;",
    "if(q[1]){if(q[2]===null)q[0].removeAttribute(q[1]);else q[0].setAttribute(q[1],q[2]);continue;}",
    "f=q[0].firstChild;if(f&&f===q[0].lastChild&&f.nodeType===3)f.nodeValue=q[2];else q[0].textContent=q[2];}}};",
    "for(i=0;i<K.length;i++)if(typeof r[i]===\"string\")m[K[i]]=r[i];",
    `n=d.querySelectorAll("["+${t}+"]");`,
    `for(i=0;i<n.length;i++){e=n[i];k=e.getAttribute(${t});${loginWord}v=m[k];if(typeof v==="string")put(e,null,v);}`,
    `n=d.querySelectorAll("["+${ph}+"]");`,
    `for(i=0;i<n.length;i++){e=n[i];v=m[e.getAttribute(${ph})];if(typeof v==="string")put(e,"placeholder",v);}`,
    `n=d.querySelectorAll("["+${la}+"]");`,
    `for(i=0;i<n.length;i++){e=n[i];v=m[e.getAttribute(${la})];if(typeof v==="string")put(e,"aria-label",v);}`,
    `n=d.querySelectorAll("["+${lg}+"]");`,
    // Only for a language with a row: the English page says nothing here.
    "if(H)for(i=0;i<n.length;i++)put(n[i],\"lang\",g);",
    `n=d.querySelectorAll("["+${sp}+"]");`,
    `for(i=0;i<n.length;i++){e=n[i];v=m[e.getAttribute(${sp})];if(typeof v!=="string")continue;`,
    `p=v.split(${cut});s=[];c=e.children;`,
    'for(j=0;j<c.length;j++)if(c[j].tagName==="SPAN")s.push(c[j]);',
    // A different number of parts means a different sentence shape: leave it.
    "if(s.length===p.length)for(j=0;j<s.length;j++)put(s[j],null,p[j]);}",
    // The web font waits for `load`; see FP_FONT_ATTR.
    `for(i=0;i<${F}.length;i++)if(${F}[i]===g){e=d.documentElement;e.setAttribute(${fa},"");`,
    `window.addEventListener("load",function(){e.removeAttribute(${fa});});}`,
    loginShow,
    "}catch(x){}})();",
  ].join("");
}

/* ── /invite/[token] ─────────────────────────────────────────────────── */

/**
 * Every key the invitation's server HTML marks: the live invitation a
 * signed-out reader is sent, and the two screens a dead link gets.
 *
 * A list of its own, beside /auth's and not added to it: /auth's table is
 * inlined into /auth's HTML for every reader, and nothing on that page shows
 * these words. The same script reads either table.
 *
 * The page is rendered per request, for nobody in particular, in English: the
 * unfurl a chat app draws from this HTML stays as it was. A classmate whose
 * stored language is Sinhala read that English from first paint, about 1.9 s
 * on Slow 4G, until their dictionary arrived at about 9.5 s.
 * tests/invite-locale-join.test.ts renders the screen and fails if a
 * translated word in it is unmarked, or if a marked key is missing here.
 *
 * Not here: what only a signed-in reader is shown ("Join pack", "Open pack",
 * "You already have access"). Those are drawn after hydration, once the route
 * has said who is reading, and are never in the HTML.
 */
export const INVITE_FIRST_PAINT_KEYS = [
  "common.signIn",
  "invite.invitedToStudy",
  "upload.untitledPack",
  "invite.meta",
  "invite.previewCount",
  "pack.answer",
  "invite.previewMore",
  "invite.previewRest",
  "invite.joinFree",
  "invite.redirectNote",
  "auth.haveAccount",
  "invite.invalidTitle",
  "invite.expiredTitle",
  "invite.invalidLink",
  "invite.expiredLink",
  "share.ctaButton",
  "common.backHome",
] as const;

/**
 * The numbers this invitation's sentences are filled with, by key. The page
 * and the table read the same object (app/invite/[token]/invite-counts.ts),
 * so the count written at first paint is the one React renders.
 */
export type InviteFirstPaintCounts = Partial<Record<string, number>>;

/**
 * One locale's strings for one invitation, in the order of
 * INVITE_FIRST_PAINT_KEYS.
 *
 * Through `translate`, the function the page's own `t()` is, so a counted
 * sentence takes the plural form and the digits React will render in that
 * language. `translate` reads only dictionaries that have been loaded, which
 * is why `inviteFirstPaintTable` loads them first.
 *
 * An entry is null, and the script leaves the English, when the locale's own
 * dictionary has no such key (`translate` would answer in English, which is
 * already there), when a counted sentence was given no count, or when a
 * `{placeholder}` is left after filling: a raw `{count}` is never printed.
 */
export function inviteFirstPaintRow(locale: Locale, counts: InviteFirstPaintCounts): Array<string | null> {
  return countedRow(INVITE_FIRST_PAINT_KEYS, locale, counts);
}

/**
 * One locale's strings for `keys`, each through `translate` and filled with
 * its number from `counts` where its sentence has one. What
 * `inviteFirstPaintRow` says, for any page's list.
 */
function countedRow(keys: readonly string[], locale: Locale, counts: Partial<Record<string, number>>): Array<string | null> {
  return keys.map((key) => {
    const own = lookup(DICTIONARIES[locale], key);
    if (typeof own !== "string" && !(own && typeof own === "object")) return null;
    const count = counts[key];
    const counted = typeof own !== "string" || /\{count\}/.test(own);
    if (counted && typeof count !== "number") return null;
    const word = translate(locale, key, counted ? { count: count as number } : undefined);
    return word === key || /\{\w+\}/.test(word) ? null : word;
  });
}

/** Every locale's row for one invitation. English has none. */
export async function inviteFirstPaintTable(counts: InviteFirstPaintCounts): Promise<Record<string, Array<string | null>>> {
  await Promise.all(LOCALES.map((locale) => loadDictionary(locale)));
  const table: Record<string, Array<string | null>> = {};
  for (const locale of LOCALES) {
    if (locale === DEFAULT_LOCALE) continue;
    table[locale] = inviteFirstPaintRow(locale, counts);
  }
  return table;
}

/** The same script as /auth's, reading the invitation's table. */
export function inviteFirstPaintScript(table: Record<string, Array<string | null>>): string {
  return firstPaintScript(table, INVITE_FIRST_PAINT_KEYS);
}

/* ── /try ────────────────────────────────────────────────────────────── */

/**
 * How /try's `fpSplit` sentences are cut: the trust line around its
 * `{privacy}` link, the upload line around its `{signup}` one. The page writes
 * each split inline, one hole per `t()` call, because tests/i18n-vars.test.ts
 * and tests/plan-quota.test.ts read the holes a screen fills from those
 * literals; this is the union of them, and tests/try-first-paint.test.ts fails
 * if the page splits a marked sentence on a hole that is not in it.
 */
export const TRY_SPLIT_PATTERN = /(\{privacy\}|\{signup\})/;

/**
 * Every key /try's prerendered HTML marks. Every Meta advert lands here, on
 * `/try?lang=CODE`, and the HTML is English: on 1.6 Mbps a Spanish, Hindi or
 * Sinhala reader read that English from about 0.7 s to about 3.2 s, until
 * their dictionary arrived, and the swap was the page's only layout shift. In
 * Sinhala the heading grew a line, the box moved 50 px and the button with it,
 * so a tap aimed at the English button landed in the box.
 *
 * A list of its own, like /invite's: it is inlined into every /try HTML,
 * English included, so it holds what that HTML shows a signed-out visitor on
 * arrival and nothing more: the nav, the heading, the box and its four
 * buttons, and the two lines under them. Not the footer, below the fold on a
 * phone, nor what only a run, a refusal or the topic box draws.
 * tests/try-first-paint.test.ts renders the page and fails if a translated
 * word in its first screen is unmarked, or if a key here is marked nowhere.
 */
export const TRY_FIRST_PAINT_KEYS = [
  "growth.try.login",
  "nav.language",
  "growth.try.eyebrow",
  "growth.try.heading",
  "growth.try.sub",
  "growth.try.label",
  "growth.try.placeholder",
  "growth.try.cta",
  "uploads.topicHint",
  "growth.try.photoCta",
  "growth.try.sampleCta",
  "growth.try.uploadNudge",
  "growth.try.uploadNudgeCta",
  "growth.try.trustLine",
  "landing.footer.privacy",
] as const;

/** What /try shows for `key` in `locale`, given the dictionary's `value`. */
export function tryFirstPaintWord(key: string, value: string, locale: Locale): string {
  return key === "nav.language" ? languageButtonLabel(value, LOCALE_NAMES[locale]) : value;
}

/**
 * One locale's strings, in the order of TRY_FIRST_PAINT_KEYS. Null, so the
 * English stays, when the key is missing or not a string, when a split
 * sentence's holes differ from English's, or when anything but a split hole is
 * left in braces: none of these keys is filled with a value, so a `{count}`
 * would be printed raw.
 */
export function tryFirstPaintRow(dictionary: unknown, english: unknown, locale: Locale): Array<string | null> {
  return TRY_FIRST_PAINT_KEYS.map((key) => {
    const value = lookup(dictionary, key);
    const source = lookup(english, key);
    if (typeof value !== "string" || typeof source !== "string") return null;
    if (placeholderOrder(value, TRY_SPLIT_PATTERN) !== placeholderOrder(source, TRY_SPLIT_PATTERN)) return null;
    const word = tryFirstPaintWord(key, value, locale);
    return /\{\w+\}/.test(word.replace(new RegExp(TRY_SPLIT_PATTERN.source, "g"), "")) ? null : word;
  });
}

/** Every locale's row for /try. English has none; the HTML is already English. */
export function tryFirstPaintTable(): Record<string, Array<string | null>> {
  const table: Record<string, Array<string | null>> = {};
  for (const locale of LOCALES) {
    if (locale === DEFAULT_LOCALE) continue;
    table[locale] = tryFirstPaintRow(DICTIONARIES[locale], DICTIONARIES[DEFAULT_LOCALE], locale);
  }
  return table;
}

/** The same script as /auth's, reading /try's table and cutting on its holes. */
export function tryFirstPaintScript(table: Record<string, Array<string | null>>): string {
  return firstPaintScript(table, TRY_FIRST_PAINT_KEYS, TRY_SPLIT_PATTERN);
}

/* ── / (the signed-out landing) ──────────────────────────────────────── */

/**
 * Every key the landing's prerendered first screen marks: the bar at the top,
 * the hero, and the demo window beside it as its first beat draws it.
 *
 * Instagram's bio link, a shared link and search all land on `/`, and its
 * HTML is English. On Fast 3G with a 4x slower CPU a Sinhala, Hindi, Korean
 * or Spanish phone read that English from about 1.5 s until hydration swapped
 * it at about 5.2 s, and the swap was the page's layout shift: CLS 0.29 in
 * Sinhala at 360x740 and 0.18 in Hindi, the hero's first button moving 30 to
 * 100 px under the thumb.
 *
 * A list of its own, like /try's, and only what a signed-out visitor sees on
 * arrival: everything under the hero is below a phone's fold and is left to
 * hydration, which keeps the bytes every reader pays for, English included,
 * to these words in nine languages. The demo window is in it because its
 * notes sample grows by lines in Sinhala, which was most of that shift.
 * tests/landing-first-paint.test.ts renders the page and fails if a
 * translated word above the marquee is unmarked, or a key here is marked
 * nowhere.
 */
export const LANDING_FIRST_PAINT_KEYS = [
  "landing.nav.howItWorks",
  "landing.nav.toolkit",
  "landing.nav.pricing",
  "landing.nav.faq",
  "nav.language",
  "landing.nav.login",
  "landing.nav.getStarted",
  "landing.nav.tryShort",
  "landing.hero.eyebrow",
  "landing.hero.titleLine1",
  "landing.hero.titleStart",
  "landing.hero.titleHighlight",
  "landing.hero.subtitle",
  "landing.hero.ctaSecondary",
  "landing.hero.ctaPrimary",
  "landing.hero.reassurance",
  "example.heroLink",
  "landing.preview.newPack",
  "landing.preview.ready",
  "landing.preview.yourNotes",
  "landing.preview.notesSample",
  "landing.badges.generate",
  "landing.badges.streak",
] as const;

/** What the landing shows for `key` in `locale`, given the dictionary's `value`. */
export function landingFirstPaintWord(key: string, value: string, locale: Locale): string {
  return key === "nav.language" ? languageButtonLabel(value, LOCALE_NAMES[locale]) : value;
}

/**
 * One locale's strings, in the order of LANDING_FIRST_PAINT_KEYS. Null, so the
 * English stays, when the key is missing in that locale or in English, is not
 * a plain string, or leaves anything in braces: none of these is filled with a
 * value, so a `{count}` would be printed raw.
 */
export function landingFirstPaintRow(dictionary: unknown, english: unknown, locale: Locale): Array<string | null> {
  return LANDING_FIRST_PAINT_KEYS.map((key) => {
    const value = lookup(dictionary, key);
    if (typeof value !== "string" || typeof lookup(english, key) !== "string") return null;
    const word = landingFirstPaintWord(key, value, locale);
    return /\{\w+\}/.test(word) ? null : word;
  });
}

/** Every locale's row for `/`. English has none; the HTML is already English. */
export function landingFirstPaintTable(): Record<string, Array<string | null>> {
  const table: Record<string, Array<string | null>> = {};
  for (const locale of LOCALES) {
    if (locale === DEFAULT_LOCALE) continue;
    table[locale] = landingFirstPaintRow(DICTIONARIES[locale], DICTIONARIES[DEFAULT_LOCALE], locale);
  }
  return table;
}

/** The same script as /auth's, reading the landing's table. It splits nothing. */
export function landingFirstPaintScript(table: Record<string, Array<string | null>>): string {
  return firstPaintScript(table, LANDING_FIRST_PAINT_KEYS);
}

/* ── /share/[share_id] ───────────────────────────────────────────────── */

/**
 * Every key a shared pack's server HTML marks, as it is drawn for a reader
 * nobody has identified yet: the nav's sign-up, the heading's label and count,
 * Share, the Save panel's sentence and its two doors, each card's four labels,
 * and the closing panel. Plus "Loading pack…", which is the whole screen when
 * the server could not read the pack, and upload.untitledPack, the heading of a pack
 * with no name of its own.
 *
 * A shared pack is opened by a friend, nearly always in a chat app's browser
 * on a phone, and its HTML is English. On Fast 3G with a 4x slower CPU a
 * Sinhala, Korean or Hindi reader read "Sign up free", "Shared study pack",
 * "Create free account" and "Question" over each card from about 0.9 s until
 * hydration swapped them at about 3.1 s, and in Sinhala at 360 px the swap
 * was the page's layout shift. With the JavaScript blocked, English for good.
 *
 * A list of its own, like /invite's: only what that HTML shows. Not Save,
 * "Open my copy", the owner's panel or a failed load's retry, which only a
 * reader the route has answered for is ever drawn. Each card's labels are one
 * entry, written into every card, so the table does not grow with the pack.
 * tests/share-first-paint.test.ts renders the page and fails if a translated
 * word in it is unmarked, or if a key here is marked nowhere.
 */
export const SHARE_FIRST_PAINT_KEYS = [
  "share.signUpFree",
  "share.loadingPack",
  "share.sharedPack",
  "upload.untitledPack",
  "share.flashcardCount",
  "pack.share",
  "share.saveIntro",
  "share.createFreeAccount",
  "share.logIn",
  "pack.question",
  "pack.clickToReveal",
  "pack.answer",
  "share.clickToSeeQuestion",
  "share.ctaTitle",
  "share.ctaBody",
  "share.ctaButton",
] as const;

/**
 * One locale's strings for one shared pack, in the order of
 * SHARE_FIRST_PAINT_KEYS. Through `translate`, the page's own `t()`, so the
 * card count is in the reader's plural form and digits; null, so the English
 * stays, when the locale has no such key or the count is not known.
 */
export function shareFirstPaintRow(locale: Locale, counts: Partial<Record<string, number>>): Array<string | null> {
  return countedRow(SHARE_FIRST_PAINT_KEYS, locale, counts);
}

/** Every locale's row for one shared pack. English has none. */
export async function shareFirstPaintTable(counts: Partial<Record<string, number>>): Promise<Record<string, Array<string | null>>> {
  await Promise.all(LOCALES.map((locale) => loadDictionary(locale)));
  const table: Record<string, Array<string | null>> = {};
  for (const locale of LOCALES) {
    if (locale === DEFAULT_LOCALE) continue;
    table[locale] = shareFirstPaintRow(locale, counts);
  }
  return table;
}

/**
 * /auth's font wait, except that a heading keeps the display face for the
 * letters it has. A shared pack's heading is the pack's own name, nearly
 * always Latin, and Bricolage is in the page's first fonts for everyone; held
 * in the system stack instead, "Cell biology basics" was two lines in Hindi at
 * 390 px until `load` and one after, and the cards under it jumped 36 px up.
 * Bricolage has no Sinhala or Devanagari, so naming it fetches neither file.
 */
export function shareFirstPaintStyle(): string {
  return Object.entries(FONT_WAIT)
    .map(([locale, stack]) => {
      const root = `html[${FP_FONT_ATTR}][data-lang="${locale}"]`;
      return `${root} body{font-family:${stack}}${root} .font-display{font-family:var(--font-display),${stack}}`;
    })
    .join("");
}

/** The same script as /auth's, reading the shared pack's table. It splits nothing. */
export function shareFirstPaintScript(table: Record<string, Array<string | null>>): string {
  return firstPaintScript(table, SHARE_FIRST_PAINT_KEYS);
}
