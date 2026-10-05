/**
 * Links the app hands to somebody else carry the sharer's language.
 *
 * The friend who opens a shared pack, a study-group invite, a quiz result, a
 * friend invite or /try's "Send these cards" has a phone of their own, and for
 * the classmates of a Sinhala or Hindi reader that phone is likely set to
 * English. With no `?lang=` the friend's language came from storage they don't
 * have yet or `navigator.language`, so a Sinhala owner's /share link opened in
 * English for the whole visit, sign-up included. Measured on main: a si owner's
 * Share produced `/share/<id>` with nothing after it, and the same link on an
 * en-US Android context stayed `lang="en"` through /auth.
 *
 * English is left off: `?lang=en` would overrule a Spanish friend's own phone.
 * And the language is added where the link is drawn, so a share_id stored
 * before this needs nothing rewritten.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_LOCALE, LANG_PARAM, LOCALES, shareLinkFor } from "../lib/i18n/config";
import { friendInviteUrl } from "../lib/friend-invite";
import { resultShareUrl } from "../lib/result-card";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ORIGIN = "https://stydra.xyz";
const OTHERS = LOCALES.filter((l) => l !== DEFAULT_LOCALE);

test("shareLinkFor leaves an English link exactly as it was, and sets the language otherwise", () => {
  for (const href of [`${ORIGIN}/share/abcdefghjkmn`, `${ORIGIN}/try?utm_source=demo_share&utm_medium=cards`]) {
    assert.equal(shareLinkFor(href, "en"), href, "an English sharer's link gained something");
    for (const locale of OTHERS) {
      const url = new URL(shareLinkFor(href, locale));
      assert.deepEqual(url.searchParams.getAll(LANG_PARAM), [locale], `${locale}: ${url}`);
      // Nothing else moves: same page, same tags.
      const without = new URL(url);
      without.searchParams.delete(LANG_PARAM);
      assert.equal(without.toString(), new URL(href).toString(), `${locale}: the link changed beyond its language`);
    }
  }
  // Set, not appended: a /try reached on ?lang=si and shared in Spanish says es once.
  assert.deepEqual(new URL(shareLinkFor(`${ORIGIN}/try?lang=si`, "es")).searchParams.getAll(LANG_PARAM), ["es"]);
  // A link that won't parse comes back as it was rather than as nothing.
  assert.equal(shareLinkFor("not a url", "si"), "not a url");
});

test("the quiz-result and friend-invite links carry a non-English sharer's language, behind the same tags", () => {
  const builders = [
    { name: "resultShareUrl", build: resultShareUrl, source: "quiz_result", medium: "share" },
    { name: "friendInviteUrl", build: friendInviteUrl, source: "friend_invite", medium: "friends" },
  ];
  for (const { name, build, source, medium } of builders) {
    const en = new URL(build(ORIGIN, "en"));
    assert.equal(en.searchParams.has(LANG_PARAM), false, `${name}: an English link carries lang`);
    for (const locale of LOCALES) {
      const url = new URL(build(ORIGIN, locale));
      assert.equal(url.pathname, "/try", `${name} ${locale}`);
      assert.equal(url.searchParams.get("utm_source"), source, `${name} ${locale}: utm_source changed`);
      assert.equal(url.searchParams.get("utm_medium"), medium, `${name} ${locale}: utm_medium changed`);
      if (locale !== DEFAULT_LOCALE) assert.equal(url.searchParams.get(LANG_PARAM), locale, `${name} ${locale}`);
    }
  }
});

test("a quiz result from a shared pack carries a non-English sharer's language to the pack's public page", () => {
  const id = "abcdefghjkmn";
  assert.equal(resultShareUrl(ORIGIN, "en", id), `${ORIGIN}/share/${id}?utm_source=quiz_result&utm_medium=share`);
  for (const locale of LOCALES) {
    const url = new URL(resultShareUrl(ORIGIN, locale, id));
    assert.equal(url.pathname, `/share/${id}`, locale);
    assert.equal(url.searchParams.get("utm_source"), "quiz_result", `${locale}: utm_source changed`);
    assert.equal(url.searchParams.get("utm_medium"), "share", `${locale}: utm_medium changed`);
    assert.deepEqual(url.searchParams.getAll(LANG_PARAM), locale === DEFAULT_LOCALE ? [] : [locale], locale);
    // A private pack's result is the demo link it always was, whatever the language.
    for (const none of [null, undefined, ""]) {
      assert.equal(resultShareUrl(ORIGIN, locale, none), resultShareUrl(ORIGIN, locale), `${locale}: ${JSON.stringify(none)}`);
      assert.equal(new URL(resultShareUrl(ORIGIN, locale, none)).pathname, "/try", locale);
    }
  }
});

test("the pack page hands out its share and invite links only through shareLinkFor", () => {
  const code = withoutComments(src("app/pack/[id]/page.tsx"));
  // Built bare and kept bare in state — the language is the screen's, not the row's.
  assert.match(code, /setShareUrl\(`\$\{window\.location\.origin\}\/share\/\$\{data\.share_id\}`\)/);
  // Every way out: the field, the copy, and the sheet.
  for (const bare of ["shareUrl", "inviteLink.url"]) {
    const name = bare.replace(".", "\\.");
    assert.doesNotMatch(code, new RegExp(`copyText\\(${name}\\)`), `${bare} is copied without its language`);
    assert.doesNotMatch(code, new RegExp(`value=\\{${name}\\}`), `${bare} is shown without its language`);
    assert.match(code, new RegExp(`copyText\\(shareLinkFor\\(${name}, locale\\)\\)`), `${bare} is not copied in the owner's language`);
    assert.match(code, new RegExp(`value=\\{shareLinkFor\\(${name}, locale\\)\\}`), `${bare} is not shown in the owner's language`);
  }
  const share = code.slice(code.indexOf("async function sharePack()"));
  const body = share.slice(0, share.indexOf("\n  }\n"));
  assert.match(body, /const url = shareLinkFor\(stored, locale\);/, "the sheet is handed the bare link");
  assert.match(body, /navigator\.share\(\{ title, url \}\)/);
  assert.match(body, /copyText\(url\)/);
});

test("the quiz, the friend invite and /try's demo share build their links with the reader's locale", () => {
  const quiz = withoutComments(src("app/quiz/[id]/page.tsx"));
  assert.match(quiz, /resultShareUrl\(window\.location\.origin, locale, pack\?\.share_id\)/);
  const invite = withoutComments(src("components/InviteClassmate.tsx"));
  assert.match(invite, /const \{ locale, t \} = useI18n\(\);/);
  assert.match(invite, /friendInviteUrl\(window\.location\.origin, locale\)/);

  const demo = withoutComments(src("app/try/page.tsx"));
  const built = demo.match(/utm_source=demo_share/g) ?? [];
  const wrapped =
    demo.match(/shareLinkFor\(`\$\{window\.location\.origin\}\$\{window\.location\.pathname\}\?utm_source=demo_share&utm_medium=cards`, locale\)/g) ?? [];
  assert.equal(built.length, 2, "sendCards and shareCards each build the demo link");
  assert.equal(wrapped.length, built.length, "a /try demo link drops the language the visitor arrived with");
});
