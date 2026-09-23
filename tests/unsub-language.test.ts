/**
 * The one English screen in an email flow that was translated on purpose.
 *
 * lib/reminders.ts says why the reminder email goes through the dictionaries:
 * it is "the message whose entire job is to bring someone back", in a product
 * built for a Sinhala-speaking audience. So a student whose language is `si`
 * gets a Sinhala email, and its footer link reads
 * "සිහිකැඳවීම් අක්‍රිය කරන්න".
 *
 * Tapping it used to open "Turn off study reminders?", under a button reading
 * "Turn off reminders", and pressing that returned "Reminders off" — three
 * English sentences in a row, on the one screen where not understanding the
 * answer means not knowing whether the emails have stopped. The next thing
 * someone does about email they can't stop is press Spam, which costs the
 * sending domain for every student on it.
 *
 * Nothing caught it because nothing could: tests/untranslated.test.ts reads the
 * dictionaries, and these sentences were not in a dictionary. They were string
 * literals in lib/unsub.ts.
 *
 * The rule below is therefore about the page rather than about a list of
 * strings — every word the reader sees has to be a value from *their*
 * dictionary. A sentence added to the renderer in English fails it whether or
 * not anyone thought to add it to a list here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  CONFIRM,
  TURNED_OFF,
  UNSUB_PAGES,
  renderUnsubPage,
  unsubPath,
} from "../lib/unsub";
import { makeUnsubToken, verifyUnsubToken, emailHtml, emailText } from "../lib/reminders";
import { LANG_PARAM, LOCALES, localeFromParam, type Locale } from "../lib/i18n/config";
import { src } from "./source-scan";

import en from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

process.env.CRON_SECRET = "test-signing-key";

const USER = "11111111-2222-3333-4444-555555555555";
const ORIGIN = "https://stydra.xyz";

// Imported as modules rather than through `loadDictionary`, deliberately: these
// are what the page *should* say, and reading them must not be what puts the
// locale in the resolver's cache. The first test below is the one that proves
// the renderer loads it for itself.
const DICTS: Record<Locale, unknown> = { en, de, es, fr, hi, ja, ko, pt, si, zh };

/** Every string in a dictionary, flat. */
function values(node: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof node === "string") out.add(node);
  else if (node && typeof node === "object") for (const v of Object.values(node)) values(v, out);
  return out;
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'",
};

/** An escaped attribute value, as the browser reads it. */
const unescape = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m]);

/**
 * What a reader actually sees on the page: the title bar and every text node,
 * with the tags taken out and the escaping undone.
 *
 * Attribute values stay out of it — the styles and the href are not sentences —
 * which is why this cuts on whole tags rather than on `<` and `>`.
 */
function visibleText(html: string): string[] {
  return html
    .replace(/<[^>]*>/g, "\n")
    .replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m])
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

// ── Every word on the page comes from the reader's own dictionary ──────────

test("the unsubscribe page is written in the language the email that led to it was", async () => {
  // First in the file on purpose. `translate` falls back to English per key
  // when a dictionary isn't in memory, so a renderer that doesn't await
  // `loadDictionary` produces a perfectly ordinary English page and reports
  // nothing — and would still pass every test below this one, because by then
  // some earlier render has loaded the locale.
  const html = await (await renderUnsubPage(CONFIRM, "si", makeUnsubToken(USER))).text();
  const sinhala = values(si);

  for (const line of visibleText(html)) {
    assert.ok(sinhala.has(line), `"${line}" is not something the Sinhala dictionary says`);
  }
  // And it is not simply English that happens to pass — si says these itself.
  assert.ok(html.includes(si.unsub.confirmTitle), "the question is not in Sinhala");
  assert.ok(html.includes(si.email.unsubscribe), "the button is not in Sinhala");
});

test("every page this endpoint can answer with reads in every language it ships in", async () => {
  for (const locale of LOCALES) {
    const known = values(DICTS[locale]);
    for (const page of UNSUB_PAGES) {
      // Rendered with the button, because the button is a sentence too and the
      // confirmation page is the only one that carries it.
      const html = await (await renderUnsubPage(page, locale, makeUnsubToken(USER))).text();
      const seen = visibleText(html);
      assert.ok(seen.length >= 4, `${locale} ${page.titleKey}: ${seen.length} lines of copy`);
      for (const line of seen) {
        assert.ok(known.has(line), `${locale}: "${line}" is not in that dictionary`);
      }
    }
  }
});

test("a page states the language it is in, the way the email does", async () => {
  // Without it a screen reader announces Sinhala with an English voice, and the
  // browser offers to translate a page that is already translated.
  for (const locale of LOCALES) {
    const html = await (await renderUnsubPage(TURNED_OFF, locale)).text();
    assert.match(html, new RegExp(`<html lang="${locale}"`), `${locale} is not declared`);
  }
});

test("no two locales are handed the same page", async () => {
  // The check above passes trivially if every locale renders English, since
  // English is in every dictionary as a fallback. These have to actually differ.
  const seen = new Map<string, Locale>();
  for (const locale of LOCALES) {
    const html = await (await renderUnsubPage(CONFIRM, locale, makeUnsubToken(USER))).text();
    const copy = visibleText(html).join(" | ");
    const already = seen.get(copy);
    assert.equal(already, undefined, `${locale} reads exactly like ${already}`);
    seen.set(copy, locale);
  }
});

// ── The language survives the press of the button ─────────────────────────

test("the confirmation form posts back to a URL that still knows the language", async () => {
  // GET asks and POST acts, so the sentence reporting what happened is rendered
  // by a second request. If the form drops the language, a Sinhala reader gets
  // a Sinhala question and an English answer — and the answer is the half that
  // matters.
  const html = await (await renderUnsubPage(CONFIRM, "si", makeUnsubToken(USER))).text();
  const action = /action="([^"]+)"/.exec(html);
  assert.ok(action, "the form posts nowhere");

  // `&` between the two parameters is `&amp;` in the markup — which is what an
  // attribute is supposed to hold, and what a browser hands back as `&`.
  const url = new URL(unescape(action[1]), ORIGIN);
  assert.equal(verifyUnsubToken(url.searchParams.get("token") ?? ""), USER);
  assert.equal(localeFromParam(url.searchParams.get(LANG_PARAM)), "si");
});

test("the route answers in the language the link carries, and in English when it carries none", async () => {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const { GET, POST } = await import("../app/api/reminders/unsubscribe/route");
  const token = makeUnsubToken(USER);
  const at = (query: string) => `${ORIGIN}/api/reminders/unsubscribe?token=${token}${query}`;

  const asked = await (await GET(new Request(at(`&${LANG_PARAM}=si`)))).text();
  assert.ok(asked.includes(si.unsub.confirmTitle), "a Sinhala link asked in English");

  // A one-click client POSTs the URL from the email footer, which carries the
  // same `lang`. This deployment has no service key, so it lands on UNAVAILABLE
  // — the language of which is the thing being checked.
  const acted = await (await POST(new Request(at(`&${LANG_PARAM}=si`), { method: "POST" }))).text();
  assert.ok(acted.includes(si.unsub.unavailableTitle), "a Sinhala link answered in English");

  // Links already sitting in inboxes were sent before there was a `lang`, and a
  // value that names no locale is what a mangled forward looks like. Both are
  // the page these all rendered before, rather than a failure.
  for (const query of ["", `&${LANG_PARAM}=`, `&${LANG_PARAM}=klingon`]) {
    const html = await (await GET(new Request(at(query)))).text();
    assert.ok(html.includes(en.unsub.confirmTitle), `"${query}" did not fall back to English`);
    assert.match(html, /<html lang="en"/);
  }
});

// ── One builder, so the four places that link here can't disagree ─────────

test("the link is built in one place, so a language can't be added to three of four", async () => {
  // It was written out by hand in the HTML body, the plain-text body, the
  // List-Unsubscribe header and the confirmation form. Three of those going
  // through `unsubPath` is a student who gets a Sinhala page from the footer
  // link and an English one from Gmail's own unsubscribe button.
  const path = "/api/reminders/unsubscribe";
  const builders = [["lib/unsub.ts", src("lib/unsub.ts")]] as const;
  for (const [rel, text] of builders) {
    assert.ok(text.includes(path), `${rel} no longer builds the link`);
  }
  const reminders = src("lib/reminders.ts");
  assert.ok(!reminders.includes(path), "lib/reminders.ts writes the unsubscribe URL by hand again");
  // Was three, when there was one message. There are three messages now — the
  // daily reminder, the one-time activation nudge and the one-time no-pack
  // nudge — so six bodies, and still a single header, because all three POST
  // through `postEmail` and it builds the List-Unsubscribe once. Each body is
  // named and checked rather than counted: a call landing in the wrong function
  // kept the old count right while one of the bodies quietly lost its link.
  const bodies = ["emailHtml", "emailText", "activationHtml", "activationText", "noPackHtml", "noPackText"];
  for (const fn of bodies) {
    const at = reminders.indexOf(`export function ${fn}(`);
    assert.ok(at !== -1, `${fn} is gone — the email bodies were renamed`);
    const body = reminders.slice(at, reminders.indexOf("\n}\n", at));
    assert.match(body, /unsubPath\(/, `${fn} has no unsubscribe link in it`);
  }
  assert.equal(
    (reminders.match(/unsubPath\(/g) ?? []).length,
    bodies.length + 1,
    "each body needs one, and the List-Unsubscribe header both messages share needs one",
  );
});

test("the email's three links all carry the language the email is written in", async () => {
  const ctx = { due: 3, streak: 0, username: null, locale: "si" as Locale };
  const t = (key: string) => key;
  for (const [what, body] of [["html", emailHtml(ctx, makeUnsubToken(USER), t)], ["text", emailText(ctx, makeUnsubToken(USER), t)]] as const) {
    assert.ok(unescape(body).includes(`${LANG_PARAM}=si`), `the ${what} body's unsubscribe link drops the language`);
  }
  // The header is built at send time and needs a network to exercise, so it is
  // checked where it is written: off `args.locale`, the same field the body uses.
  assert.match(src("lib/reminders.ts"), /"List-Unsubscribe": `<\$\{APP_URL\}\$\{unsubPath\(token, args\.locale\)\}>`/);
});

test("a token stays a token through the query string", async () => {
  // base64url has no characters a query string minds, but the builder escapes
  // anyway — and the escaping must not change what verifies.
  const token = makeUnsubToken(USER);
  const url = new URL(unsubPath(token, "si"), ORIGIN);
  assert.equal(url.searchParams.get("token"), token);
  assert.equal(verifyUnsubToken(url.searchParams.get("token") ?? ""), USER);
});

// ── what the page promises the switch does ──

/**
 * A word for each channel, in each language, as that language's own copy
 * already writes it. Substrings, so that an inflected form still counts:
 * "notificaciones" contains "notificac", "Benachrichtigungen" contains
 * "Benachrichtigung".
 */
const CHANNEL_WORDS: Record<Locale, { email: string; push: string }> = {
  en: { email: "email", push: "notification" },
  es: { email: "correo", push: "notificac" },
  fr: { email: "e-mail", push: "notification" },
  pt: { email: "e-mail", push: "notificaç" },
  de: { email: "E-Mail", push: "Benachrichtigung" },
  hi: { email: "ईमेल", push: "सूचना" },
  zh: { email: "邮件", push: "通知" },
  ja: { email: "メール", push: "通知" },
  ko: { email: "메일", push: "알림" },
  si: { email: "ඊමේල්", push: "දැනුම්දීම්" },
};

test("the page names both channels the one switch turns off", () => {
  // `reminders_enabled` is one column. The route behind this page clears it,
  // and `prefsVerdict` is what *both* senders ask before they send — so
  // pressing the button here stops the email and the lock screen together.
  // The page used to promise only the email, which was wrong in both
  // directions: a student silencing their phone was told the notifications
  // were untouched, and a student who only wanted the mail to stop lost the
  // notifications without being warned.
  const missing: string[] = [];
  for (const locale of LOCALES) {
    const dict = DICTS[locale] as { unsub: Record<string, string> };
    const { email, push } = CHANNEL_WORDS[locale];
    for (const key of ["offBody", "confirmBody"]) {
      const sentence = dict.unsub[key];
      if (!sentence.includes(email)) missing.push(`${locale} unsub.${key}: no word for email`);
      if (!sentence.includes(push)) missing.push(`${locale} unsub.${key}: no word for notifications`);
    }
  }
  assert.deepEqual(missing, []);
});

test("both senders still read the column this page writes", () => {
  // The claim above is only true while it is true. If either sender stops
  // asking, the page is promising something it no longer delivers, and this
  // is the test that should send someone back to the copy.
  assert.match(src("app/api/reminders/unsubscribe/route.ts"), /reminders_enabled/);
  for (const rel of ["app/api/cron/reminders/route.ts", "lib/push-send.ts"]) {
    assert.match(src(rel), /prefsVerdict\(/, `${rel} no longer asks prefsVerdict`);
  }
});
