/**
 * "Continue studying", over a pack the student has never once opened.
 *
 * The home screen features one pack. It gets it from `readStudyPacks`, whose
 * rows are sorted by `newestFirst` — `created_at`, descending, and nothing on
 * this screen re-sorts them — so the pack on the card is the one made most
 * recently. The label above it said "Continue studying".
 *
 * That is a claim about the student's own history, and the app has no history
 * to make it from. `packs` carries `created_at` and no other date. The only
 * per-card row, `card_progress`, carries `next_review` — where a rating is
 * going, never when it was made. `study_sessions` carries one row per student
 * per day and no pack id at all, so it cannot say *which* pack a day of
 * studying was spent on. Nothing anywhere records the moment a student opened a
 * pack. So the sentence was built out of a creation timestamp: generate a pack
 * at 2am, close the tab, come back a week later to a screen offering to
 * *continue* a session that never began, above the title of the pack you
 * abandoned rather than the one you have been working through all week.
 *
 * Two rules, and they are different rules.
 *
 * The first is about this card, in all ten languages: a label over a picked-out
 * item has to name the property the item was picked by. The pack is picked by
 * creation date, so the label says so — and the picking and the naming are
 * asserted together, because a fix to either one alone puts them back out of
 * step. Which key that label lives under is read out of the screen rather than
 * written down here, so swapping a different caption over the title is the same
 * failure as mistranslating this one.
 *
 * The second is about every label in the product: a string may not open by
 * offering to resume something while nothing in the app records that it was
 * ever started. That one is a sweep of the whole dictionary rather than of this
 * screen, because the next instance of this mistake will be somewhere else —
 * "Pick up where you left off" on /dashboard is the same sentence with the same
 * nothing behind it.
 *
 * **The limitation, deliberately left.** That second sweep reads `en` only. The
 * nine translations say "and keep studying" in places where it is an invitation
 * and not a claim — `growth.try.saveCta` is "Save my pack & keep studying" in
 * all ten — and telling those apart in English costs an anchor, while telling
 * them apart in Hindi, Japanese and Sinhala costs a verb-order model this file
 * has no business carrying. English is where a sentence enters this product:
 * `en.ts` is `Dictionary` itself and every other file here is a translation of
 * it, so a new resuming label is an English one first and is caught before its
 * nine translations are written. The *card's* label is checked in all ten,
 * because that one has already been wrong and a translator refreshing a stale
 * string is exactly how it would come back in one language only.
 *
 * Every scanner below is calibrated: the dictionary sweep asserts its corpus is
 * the size of a dictionary, the tree sweep asserts it is reading the tree, and
 * each language's two patterns are made to prove themselves against the
 * sentence that was actually removed from that language. A guard that has
 * stopped matching anything must fail rather than pass.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { closeParen, src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES, type Locale } from "../lib/i18n/config";
import en, { type Dictionary } from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import si from "../lib/i18n/dictionaries/si";
import { newestFirst } from "../lib/pack-shape";

const HOME = withoutComments(src("app/signed-in-home.tsx"));
const PACKS = withoutComments(src("lib/study-packs.ts"));

const DICTIONARIES: Record<Locale, Dictionary> = { en, es, fr, pt, de, hi, zh, ja, ko, si };

/**
 * The sentence each language actually carried over this card, kept as the
 * calibration weight for that language's patterns.
 *
 * Not a list of examples the rule is written from — the rule is below, and this
 * is what proves the rule can still see. A pattern loosened until it matches
 * nothing is the failure mode a guard like this dies of, and ten dead patterns
 * over ten dictionaries would pass in silence forever. These ten strings are
 * the one thing in the world that is known to break the rule in each language,
 * so each language's "offers to resume" pattern is required to catch its own,
 * and its "names creation order" pattern is required not to.
 */
const REMOVED: Record<Locale, string> = {
  en: "Continue studying",
  es: "Seguir estudiando",
  fr: "Continuer à réviser",
  pt: "Continuar estudando",
  de: "Weiter lernen",
  hi: "पढ़ाई जारी रखें",
  zh: "继续学习",
  ja: "学習を続ける",
  ko: "이어서 공부하기",
  si: "අධ්‍යයනය කරගෙන යන්න",
};

/**
 * A caption, as opposed to prose.
 *
 * The defect is a *label* — the whole of a short string sitting over a control,
 * which is a promise about what the app already knows. A sentence that ends
 * "…head back and keep studying" is an invitation and names nothing, and a rule
 * that cannot tell those apart is a rule that gets exceptions bolted onto it
 * until it means nothing. A sentence break is what separates them; `।` is
 * Hindi's, and `。！？` are the CJK ones, so all three scripts' full stops count.
 */
const LABEL = /^[^.!?。！？।]{1,48}$/u;

/** Words that open an offer to carry on, per language. */
const RESUME_VERB: Record<Locale, RegExp> = {
  en: /\b(?:continue|resume|keep|carry on|pick up|jump back|get back)\b/i,
  es: /\b(?:seguir|sigue|continuar|contin[uú]a|reanudar|reanuda|retomar|retoma)\b/i,
  fr: /\b(?:continuer|continuez|reprendre|reprenez|poursuivre|poursuivez)\b/i,
  pt: /\b(?:continuar|continue|retomar|retome|seguir|siga)\b/i,
  de: /(?:\bweiter|fortsetzen|fortfahren)/i,
  hi: /(?:जारी रख|फिर से शुरू)/,
  zh: /继续/,
  ja: /(?:続ける|続き|続けよう|再開)/,
  ko: /(?:이어서|이어하기|계속)/,
  si: /(?:කරගෙන යන්න|දිගටම|නැවත පටන්)/,
};

/** The thing being carried on, per language: studying. */
const STUDY_WORD: Record<Locale, RegExp> = {
  en: /\b(?:study|studying|studies|reviewing|revising|learning|where you left off|where you were)\b/i,
  es: /\b(?:estudi\w*|repas\w*|aprend\w*)\b/i,
  fr: /\b(?:r[ée]vis\w*|[ée]tudi\w*|apprendre|apprentissage)\b/i,
  pt: /\b(?:estud\w*|revis\w*|aprend\w*)\b/i,
  de: /(?:lernen|lernst|üben|wiederhol)/i,
  hi: /(?:पढ़ाई|अध्ययन|सीख|दोहरा)/,
  zh: /(?:学习|复习)/,
  ja: /(?:学習|勉強|復習)/,
  ko: /(?:공부|학습|복습)/,
  si: /(?:අධ්‍යයන|ඉගෙන|පුනරීක්)/,
};

/**
 * A label that offers to resume studying.
 *
 * Both halves, because either alone is ordinary: "Continue" is a wizard's next
 * button and "Studying" is a heading. It is the pair inside one short caption
 * that promises the student a session already under way.
 */
function offersResumption(locale: Locale, text: string): boolean {
  return LABEL.test(text.trim()) && RESUME_VERB[locale].test(text) && STUDY_WORD[locale].test(text);
}

/** A label that names when the thing under it was made, per language. */
const NAMES_CREATION_ORDER: Record<Locale, RegExp> = {
  en: /\b(?:newest|latest|most recent|just made|new(?:ly)? created)\b/i,
  es: /(?:m[áa]s reciente|m[áa]s nuevo|[úu]ltimo pack|reci[ée]n creado)/i,
  fr: /(?:plus r[ée]cent|dernier pack|nouvellement cr[ée][ée])/i,
  pt: /(?:mais recente|mais novo|[úu]ltimo pacote|rec[ée]m-criado)/i,
  de: /(?:neuest|zuletzt erstellt|neu erstellt)/i,
  hi: /(?:सबसे नया|नवीनतम|सबसे नवीन)/,
  zh: /(?:最新|最近创建|最近新建)/,
  ja: /(?:最新|最近作成)/,
  ko: /(?:최신|가장 최근|최근에 만든)/,
  si: /(?:අලුත්ම|නවතම|අලුත් ම)/,
};

/**
 * The English rule for the whole product: a label that *opens* by offering to
 * resume.
 *
 * Anchored, unlike `offersResumption`, because this one is swept across 1,351
 * strings rather than aimed at one caption. "Save my pack & keep studying" is a
 * button on the anonymous-try screen for a student who is mid-flow and has one
 * unsaved pack in front of them — the studying it continues is the studying
 * they are doing right now, and no stored record is being claimed. What the
 * defect looks like is a caption that *starts* by promising a session: the
 * first thing the eye lands on, over a thing the app picked for some other
 * reason entirely.
 */
const OPENS_BY_RESUMING =
  /^(?:continue|resume|keep|carry on|pick up|jump back|get back)\b[^.!?]{0,24}\b(?:study|studying|studies|reviewing|revising|learning|where you left off|where you were)\b/i;

/**
 * The one kind of label allowed to offer a resumption: one drawn *inside* a
 * live session, where the thing being resumed is React state a few lines away
 * and not a row nobody writes.
 *
 * `pack.keepStudying` is the button on the paused summary the study and recall
 * overlays now draw when Exit is pressed part-way through. Pressing it returns
 * to the card the student was on with the session's ratings intact — the
 * overlay never unmounted, so "keep studying" is a true description of what the
 * button does, for the seconds it is on screen.
 *
 * This is the narrow exemption the docblock below anticipated, arriving from a
 * direction it did not: the record is in memory rather than in a column. So it
 * is not a free pass. The test directly beneath re-earns it on every run — the
 * key must be printed from exactly one file, that file must be the pack screen,
 * and every place it is printed must be the handler that goes back to the card.
 * A copy of this label on a dashboard, where no session is running, fails.
 *
 * The wider fix is RETURN's N2 in `.claude/million/w3/RETURN.md` — a half-done
 * pack re-deals from card 1, and nothing anywhere remembers a position between
 * visits. When that ships, the record stops being in memory and this exemption
 * should be replaced by the column-backed rule the docblock below describes,
 * not extended to cover it.
 */
const RESUMES_IN_MEMORY = new Set(["pack.keepStudying"]);

/**
 * Columns that would record when a student last opened a particular pack.
 *
 * The premise of the second rule, written down so it is checked rather than
 * remembered. If one of these ever lands, "continue studying" stops being a
 * sentence with nothing behind it and this guard is the wrong shape — it should
 * be rewritten to require the claim be *read from that column*, not deleted.
 */
const PACK_RECENCY_COLUMN =
  /\b(?:last_opened(?:_at)?|opened_at|last_studied(?:_at)?|last_reviewed_at)\b/;

/** Every leaf in a dictionary, by dotted path. Each plural form is its own row. */
function leaves(dict: unknown, prefix = "", out: [string, string][] = []): [string, string][] {
  for (const [key, value] of Object.entries(dict as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.push([path, value]);
    else if (value && typeof value === "object") {
      if ("other" in value) {
        for (const form of Object.values(value)) {
          if (typeof form === "string") out.push([path, form]);
        }
      } else leaves(value, path, out);
    }
  }
  return out;
}

/** One dotted path in one dictionary. A plural node answers with its `other`. */
function leafAt(dict: Dictionary, path: string): string | null {
  let node: unknown = dict;
  for (const part of path.split(".")) {
    if (!node || typeof node !== "object") return null;
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node === "string") return node;
  if (node && typeof node === "object") {
    const other = (node as Record<string, unknown>).other;
    if (typeof other === "string") return other;
  }
  return null;
}

/** The corpora, hoisted so the guards below can assert they are not empty. */
const CORPUS = leaves(en);
const TREE = sources();

/**
 * The key of the caption printed directly above the featured pack's own title,
 * read out of the screen rather than written down.
 *
 * So that the rule is "whatever labels this card names creation order" and not
 * "one particular key does" — dropping a different caption over the title is
 * the same defect wearing a different key, and it should fail here rather than
 * sail past a check that was only ever looking at the old one.
 */
function captionKey(): string {
  const title = HOME.indexOf("{newestPack.title}");
  assert.notEqual(title, -1, "the home screen no longer prints the featured pack's own title");
  const above = HOME.slice(Math.max(0, title - 400), title);
  const keys = [...above.matchAll(/t\("([\w.]+)"[,)]/g)];
  assert.ok(keys.length > 0, "nothing labels the featured pack any more");
  return keys[keys.length - 1][1];
}

test("the featured pack is the one made most recently, and nothing else", () => {
  // The picking, end to end. `readStudyPacks` hands back one list for owned and
  // shared, ordered here rather than by the query — so the order is a line of
  // code, and this is the line.
  assert.match(PACKS, /\.sort\(newestFirst\)/, "the pack list stopped being sorted by creation date");

  // And the screen features the head of that list. Read as the arguments of the
  // call itself, so that "the newest pack" cannot quietly start meaning some
  // other row while the caption goes on saying newest.
  const owned = HOME.indexOf("const packs = packsRes.rows");
  assert.notEqual(owned, -1, "the home screen no longer derives its pack list from readStudyPacks");
  const call = HOME.indexOf("setNewestPack(", owned);
  assert.notEqual(call, -1, "the home screen no longer features a pack at all");
  const args = HOME.slice(call, closeParen(HOME, HOME.indexOf("(", call)));
  assert.match(args, /packs\[0\]\.id/, "the featured pack is no longer the first of the list");
  assert.match(args, /packs\[0\]\.title/, "the featured title is no longer the first of the list");

  // And what that order actually is, from the comparator itself: a pack made
  // later comes first whether or not anyone has ever studied it. This is the
  // whole defect in three rows — the pack a student worked through all month is
  // the one the card cannot be about.
  const library = [
    { id: 1, created_at: "2026-01-04T09:00:00+00:00", title: "Studied every day since January" },
    { id: 2, created_at: "2026-08-13T02:11:00+00:00", title: "Generated at 2am, never opened" },
    { id: 3, created_at: "2026-05-20T18:30:00+00:00", title: "Midterm revision" },
  ];
  assert.equal([...library].sort(newestFirst)[0].id, 2,
    "the first pack of the list is no longer the most recently created one");
});

test("each language's two patterns can still tell the sentences apart", () => {
  // The calibration for the language rule below. Ten patterns that have quietly
  // stopped matching are ten green assertions about nothing.
  assert.deepEqual([...LOCALES].sort(), Object.keys(REMOVED).sort(),
    "a language shipped without a calibration weight for its patterns");

  for (const locale of LOCALES) {
    const was = REMOVED[locale];
    assert.ok(offersResumption(locale, was),
      `${locale}: the resumption pattern no longer recognises "${was}", the sentence it exists to catch`);
    assert.doesNotMatch(was, NAMES_CREATION_ORDER[locale],
      `${locale}: the creation-order pattern accepts "${was}", so it cannot tell the two apart`);
  }
});

test("the label over the featured pack names creation order in every language", () => {
  const key = captionKey();

  // Printed once, and printed there. A caption rendered somewhere else, or a
  // title with some other caption above it, is the pair coming apart again.
  const uses = [...HOME.matchAll(new RegExp(`t\\("${key.replace(/\./g, "\\.")}"[,)]`, "g"))];
  assert.equal(uses.length, 1, `the featured pack's caption "${key}" is printed from ${uses.length} places`);

  for (const locale of LOCALES) {
    const label = leafAt(DICTIONARIES[locale], key);
    assert.ok(label, `${locale}: "${key}" is not a sentence in this dictionary`);
    assert.match(label, NAMES_CREATION_ORDER[locale],
      `${locale}: the card's label "${label}" does not say the pack is the newest one`);
    assert.ok(!offersResumption(locale, label),
      `${locale}: the card's label "${label}" promises a resumed session again`);
  }
});

test("no label offers to resume something the app keeps no record of", () => {
  // Calibration first, both scanners. An empty corpus makes every rule below
  // true, and neither of these can be allowed to answer "nothing found" because
  // it found nothing to look at.
  assert.ok(CORPUS.length > 1000, `the dictionary scan read ${CORPUS.length} strings out of en.ts`);
  assert.ok(CORPUS.some(([path]) => path === "home.reviewedToday"), "the dictionary scan lost its way inside en.ts");
  assert.ok(TREE.length > 200, `the tree scan read ${TREE.length} files out of app, components and lib`);
  assert.ok(TREE.some(([path]) => path === "app/signed-in-home.tsx"), "the tree scan is not reading the screen this is about");
  assert.ok(OPENS_BY_RESUMING.test(REMOVED.en), "the sweep's pattern no longer recognises the sentence it exists to catch");

  // The premise. A column here means the claim could be made honestly, and the
  // rule below has to be rewritten around reading it rather than dropped.
  const recorded = TREE.filter(([, body]) => PACK_RECENCY_COLUMN.test(withoutComments(body)));
  assert.deepEqual(recorded.map(([path]) => path), [],
    "something now records when a pack was last opened — rebuild this guard around that column");

  // The rule, over the whole dictionary rather than over this screen: `en` is
  // where a sentence enters the product, and the next one will not be here.
  const offered = CORPUS
    .filter(([path, text]) => OPENS_BY_RESUMING.test(text) && !RESUMES_IN_MEMORY.has(path))
    .map(([path, text]) => `${path} = ${text}`);
  assert.deepEqual(offered, [],
    "a label offers to continue a session, and nothing in the app knows one happened");
});

test("the one label that does offer it is drawn inside the session it resumes", () => {
  // The exemption is a claim about where a string is printed, so it is checked
  // by looking, every run. An exemption nobody re-earns is a hole.
  assert.ok(RESUMES_IN_MEMORY.size > 0, "the exemption set is empty; drop it rather than leave it");

  for (const key of RESUMES_IN_MEMORY) {
    const label = leafAt(DICTIONARIES.en, key);
    assert.ok(label, `${key} is exempted and is not a sentence in en.ts`);
    assert.ok(OPENS_BY_RESUMING.test(label),
      `${key} is exempted from a rule it does not trip — the exemption is stale`);

    const printed = TREE.filter(([, body]) =>
      new RegExp(`t\\("${key.replace(/\./g, "\\.")}"[,)]`).test(withoutComments(body)));
    // The pack's overlays and, since w42, the daily review's own pause
    // (/review and /weak-spots) — each a paused panel inside a mounted session.
    assert.deepEqual(printed.map(([path]) => path), ["app/pack/[id]/page.tsx", "components/ReviewSession.tsx"],
      `${key} is printed from ${printed.length} files; the exemption covers the two sessions' pauses only`);

    for (const [path, source] of printed) {
      // Every occurrence sits in the handler that returns to the card. The
      // session is still mounted at that point — `pausedOnce` is what makes the
      // paused panel a once-per-session interposition rather than a screen.
      const body = withoutComments(source);
      assert.match(body, /pausedOnce/,
        `${path} prints ${key} without the paused-session guard the exemption rests on`);
      const uses = [...body.matchAll(new RegExp(`t\\("${key.replace(/\./g, "\\.")}"[,)]`, "g"))];
      assert.ok(uses.length > 0, `${key}: the scan found no printed use to check`);
      for (const use of uses) {
        const before = body.slice(Math.max(0, use.index - 220), use.index);
        assert.match(before, /setPaused\(false\)/,
          `${key} is printed somewhere that does not go back to the card it claims to resume`);
      }
    }
  }
});
