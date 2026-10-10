/**
 * A pack titled in a script the share card cannot draw goes out on the
 * script-free card, not as boxes, not with its letters in the wrong order, and
 * not as a 500.
 *
 * The card is rendered by Satori with no fonts of our own and no shaping
 * engine. Rendering one title per script on a3dfa02 (lib/og-script.ts has the
 * list) showed Sinhala as a row of rectangles, Hindi and Tamil with their
 * prefixed vowel signs drawn after the consonant, Thai with its tone marks
 * swallowed, Hebrew backwards, and Arabic throwing inside Satori (once its
 * Google font had loaded) so the link had no preview image at all. Latin, Greek, Cyrillic, Chinese, Japanese and Korean
 * came out right and keep their names.
 *
 * The render tests below call the route itself against a stub PostgREST. They
 * never reach the network: every font request Satori makes is recorded and
 * refused, so "asked for no font" is the observable for "drew only what its
 * built-in Latin face holds" — and Korean, which does ask, proves the probe is
 * listening.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import { needsScriptFallback, withoutEmoji } from "../lib/og-script";
import { LOCALES } from "../lib/i18n/config";
import { withoutComments } from "./strip-comments";

const ROOT = join(__dirname, "..");
const ROUTE = "app/share/[share_id]/opengraph-image.tsx";

// ── the rule ─────────────────────────────────────────────────────────────

/** One real-looking pack title per script that broke in the render. */
const BROKEN: Record<string, string> = {
  Sinhala: "ජීව විද්‍යාව - සෛල ව්‍යුහය",
  Devanagari: "जीव विज्ञान: कोशिका की संरचना",
  Bengali: "জীববিজ্ঞান: কোষের গঠন",
  Gurmukhi: "ਜੀਵ ਵਿਗਿਆਨ: ਸੈੱਲ ਦੀ ਬਣਤਰ",
  Gujarati: "જીવવિજ્ઞાન: કોષની રચના",
  Oriya: "ଜୀବ ବିଜ୍ଞାନ: କୋଷର ଗଠନ",
  Tamil: "உயிரியல் - செல் அமைப்பு",
  Telugu: "జీవశాస్త్రం: కణ నిర్మాణం",
  Kannada: "ಜೀವಶಾಸ್ತ್ರ: ಕೋಶದ ರಚನೆ",
  Malayalam: "ജീവശാസ്ത്രം: കോശഘടന",
  Thai: "ชีววิทยา ที่นี่ โครงสร้างเซลล์",
  Lao: "ຊີວະວິທະຍາ ໂຄງສ້າງເຊວ",
  Myanmar: "ဇီဝဗေဒ ဆဲလ်ဖွဲ့စည်းပုံ",
  Khmer: "ជីវវិទ្យា រចនាសម្ព័ន្ធកោសិកា",
  Tibetan: "སྐྱེ་དངོས་རིག་པ།",
  Arabic: "علم الأحياء: بنية الخلية",
  Hebrew: "ביולוגיה: מבנה התא",
  Armenian: "Կենսաբանություն բջիջ",
  Georgian: "ბიოლოგია: უჯრედის აგებულება",
  Ethiopic: "ባዮሎጂ የሕዋስ መዋቅር",
};

/** Titles the render drew correctly, which must keep their names. */
const DRAWN: Record<string, string> = {
  English: "Cell biology: structure and function",
  Spanish: "Biología: estructura celular",
  French: "Biologie : la structure de la cellule",
  Portuguese: "Biologia: estrutura da célula",
  German: "Zellbiologie: Aufbau & Größe",
  Vietnamese: "Sinh học: Cấu trúc tế bào",
  "Vietnamese, decomposed": "Sinh học: Cấu trúc tế bào".normalize("NFD"),
  Korean: "생물학 세포 구조",
  Japanese: "生物学 細胞の構造",
  "Chinese, simplified": "生物学 细胞结构",
  "Chinese, traditional": "生物學 細胞結構",
  Russian: "Биология: строение клетки",
  Greek: "Βιολογία: δομή του κυττάρου",
  "digits and emoji": "Chem 101 — week 3 🧪🔥",
  "the untitled name": "Study pack",
};

test("a title in a script the card cannot draw falls back", () => {
  for (const [script, title] of Object.entries(BROKEN)) {
    assert.equal(needsScriptFallback(title), true, `${script} would be drawn: ${title}`);
  }
});

test("a title the card draws correctly keeps its name", () => {
  for (const [what, title] of Object.entries(DRAWN)) {
    assert.equal(needsScriptFallback(title), false, `${what} lost its name: ${title}`);
  }
});

test("one letter the card cannot draw is enough", () => {
  // A mixed title is still a broken headline: the boxes are in the middle of it.
  assert.equal(needsScriptFallback("Biology - ජීව විද්‍යාව"), true);
  assert.equal(needsScriptFallback("Chapter 4 क"), true);
  assert.equal(needsScriptFallback("ท"), true);
});

test("every language Stydra ships has decided whether its titles are drawn", () => {
  // Tied to LOCALES, so an eleventh language fails here until someone renders
  // one of its titles and puts it on the right side.
  const sample: Record<string, [string, boolean]> = {
    en: ["Cell biology", false],
    es: ["Biología celular", false],
    fr: ["Biologie cellulaire", false],
    pt: ["Biologia celular", false],
    de: ["Zellbiologie für Anfänger", false],
    hi: ["कोशिका जीव विज्ञान", true],
    zh: ["细胞生物学", false],
    ja: ["細胞生物学のまとめ", false],
    ko: ["세포 생물학", false],
    si: ["සෛල ජීව විද්‍යාව", true],
  };
  assert.deepEqual(Object.keys(sample).sort(), [...LOCALES].sort());
  for (const [locale, [title, falls]] of Object.entries(sample)) {
    assert.equal(needsScriptFallback(title), falls, `${locale}: ${title}`);
  }
});

// ── emoji ────────────────────────────────────────────────────────────────

test("an emoji is taken out of the name and the words close up", () => {
  const cases: Record<string, [string, string]> = {
    "the audit's title": ["Biology 🧬 finals", "Biology finals"],
    "a ZWJ family": ["Family 👨‍👩‍👧‍👦 tree", "Family tree"],
    "a flag": ["🇰🇷 Korean history", "Korean history"],
    "a subdivision flag (tag characters)": ["🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F} Scots law", "Scots law"],
    "a keycap keeps its digit": ["Unit 3\uFE0F\u20E3 review", "Unit 3 review"],
    "a keycap with no variation selector": ["Unit 3\u20E3", "Unit 3"],
    "a hand with a skin tone": ["Anatomy 👍🏽 quiz", "Anatomy quiz"],
    "a Unicode 15 emoji": ["Earthquakes 🫨", "Earthquakes"],
    "an emoji-presentation heart": ["I ❤\uFE0F chem", "I chem"],
    "a text-presentation heart": ["cards ♥ and ♀ ♂", "cards and"],
    "several, with the title between": ["🔥 Chem 101 — week 3 🧪🔥", "Chem 101 — week 3"],
    "an emoji against its neighbours": ["Bio🧬logy", "Biology"],
    "a copyright sign told to be an emoji": ["AP©\uFE0F notes", "AP© notes"],
    "a copyright sign told to be text": ["AP©\uFE0E notes", "AP© notes"],
    "the plain heart of a Japanese keyboard": ["I \u2764\uFE0E chem", "I chem"],
    "a card suit told to be text": ["\u2665\uFE0E hearts", "hearts"],
  };
  for (const [what, [title, plain]] of Object.entries(cases)) {
    assert.equal(withoutEmoji(title), plain, what);
  }
});

test("a name that was only emoji has nothing left to draw", () => {
  for (const title of ["🧬", "🧬🔥 ✨", "👨‍👩‍👧‍👦", "🇰🇷🇯🇵", "👍🏽 \uFE0F", "🔥 — 🔥", "✨!!✨"]) {
    assert.equal(withoutEmoji(title), "", JSON.stringify(title));
  }
});

test("a name with no emoji in it comes back as it went in", () => {
  for (const title of [
    "Chapter 3 #2",
    "5 * 3 = 15",
    "AP® Biology © 2026 — Pearson™",
    "Na+ ↔ K+ exchange → ATP",
    "Q&A: “what?” (part 1/2), 50% done…",
    "double  spaced   title",
    "!!!",
    ...Object.values(DRAWN).filter((t) => !/\p{Extended_Pictographic}/u.test(t)),
    ...Object.values(BROKEN),
  ]) {
    assert.equal(withoutEmoji(title), title, title);
  }
});

test("everything the renderer would fetch a picture for is taken out", () => {
  // Satori's own test for "this is an emoji" starts at \p{Emoji} (it sets the
  // bare digits, # and * aside). The signs below are in that property and stay:
  // the built-in face has their glyphs, so they are drawn as text — the render
  // test further down holds that with the network refused.
  const stays = new Set([..."©®™↔↕↖↗↘↙↩↪▶◀"].map((c) => c.codePointAt(0)));
  const leaks: string[] = [];
  for (let cp = 0x80; cp <= 0x10ffff; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    const c = String.fromCodePoint(cp);
    if (!/[\p{Emoji}\p{Extended_Pictographic}]/u.test(c)) continue;
    const want = stays.has(cp) ? `a ${c} b` : "a b";
    if (withoutEmoji(`a ${c} b`) !== want) leaks.push(cp.toString(16));
    // And with either variation selector after it. A selector left behind is a
    // box in the headline; one left on a sign that stays makes Satori read the
    // pair as an emoji and fetch it (a9-fe0e.svg for "©" + U+FE0E).
    for (const vs of ["\uFE0E", "\uFE0F"]) {
      if (withoutEmoji(`a ${c}${vs} b`) !== want) leaks.push(`${cp.toString(16)}+${vs.codePointAt(0)!.toString(16)}`);
    }
  }
  assert.deepEqual(leaks, []);
});

// ── the card ─────────────────────────────────────────────────────────────

const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

test("the card asks before it draws a pack's name", () => {
  const source = withoutComments(src(ROUTE));
  assert.match(source, /import \{ needsScriptFallback, withoutEmoji \} from "@\/lib\/og-script";/);
  // The name that would be drawn is the one checked — packName's output, so an
  // untitled pack's default name goes through the same gate.
  assert.match(source, /const name = pack \? packName\(pack\.title\) : null;/);
  // An emoji comes out first (the renderer would fetch its picture), so the
  // script is asked of the words that will be drawn.
  assert.match(source, /const plain = name \? withoutEmoji\(name\) : "";/);
  assert.match(source, /const headline = plain && !needsScriptFallback\(plain\) \? plain : /);
  assert.match(source, /clampToWidth\(headline,/);
  // And the fix is not a font: no font files, no `fonts:` option on the image.
  assert.ok(!/\.(ttf|otf|woff2?)\b/.test(source), "the card loads a font file");
  assert.ok(!/\bfonts\s*:/.test(source), "the card passes its own fonts");
});

// A stub PostgREST that answers the share lookup with one pack per share id.
const TITLES: Record<string, string> = {
  si: BROKEN.Sinhala,
  hi: BROKEN.Devanagari,
  ta: BROKEN.Tamil,
  th: BROKEN.Thai,
  ar: BROKEN.Arabic,
  ko: DRAWN.Korean,
  en: DRAWN.English,
  emoji: "Biology 🧬 finals",
  plain: "Biology finals",
  signs: "AP® Biology © 2026 — Pearson™ ↔ ↕ ↖ ↗ ↘ ↙ ↩ ↪ ▶ ◀",
  textSign: "AP©\uFE0E notes",
  textSignPlain: "AP© notes",
  textHeart: "I \u2764\uFE0E chem",
  textHeartPlain: "I chem",
};

const server: Server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://stub");
  const id = (url.searchParams.get("share_id") ?? "").replace(/^eq\./, "");
  res.setHeader("content-type", "application/json");
  const title = TITLES[id];
  if (!url.pathname.endsWith("/packs") || title === undefined) return void res.end("[]");
  const flashcards = [
    { front: "a", back: "b" },
    { front: "c", back: "d" },
    { front: "e", back: "f" },
  ];
  res.end(JSON.stringify([{ id: 7, user_id: "u", title, flashcards, study_guide: [], key_concepts: [] }]));
});

/** Every font Satori asked Google for, by family. Always refused. */
let fontAsks: string[] = [];
/** Every address a render asked for that is neither the stub nor Google Fonts. */
let otherAsks: string[] = [];
const realFetch = globalThis.fetch;
const realError = console.error;

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "stub-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname === "127.0.0.1") return realFetch(input, init);
    if (url.hostname === "fonts.googleapis.com") {
      fontAsks.push(url.searchParams.get("family") ?? url.search);
    } else if (/^https?:$/.test(url.protocol)) {
      // Not the renderer's own built-in face, which it reads from a data: URL.
      otherAsks.push(`${url.hostname}${url.pathname}`);
    }
    throw new Error(`no network in tests: ${url.hostname}`);
  }) as typeof fetch;
  // Satori logs each refused font; the refusal is the point, not news.
  console.error = (...args: unknown[]) => {
    if (String(args[0]).startsWith("Failed to load dynamic font")) return;
    realError(...args);
  };
});

after(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
  server.close();
});

async function render(shareId: string): Promise<{ status: number; png: Buffer; fonts: string[] }> {
  const { default: Image } = await import(`../${ROUTE}`);
  fontAsks = [];
  const res: Response = await Image({ params: Promise.resolve({ share_id: shareId }) });
  const png = Buffer.from(await res.arrayBuffer());
  return { status: res.status, png, fonts: fontAsks };
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

test("a Sinhala, Hindi, Tamil, Thai or Arabic pack's card draws only what its own font holds", async () => {
  // Arabic is here for more than tofu: with Noto Sans Arabic loaded, Satori's
  // Arabic ligature step threw on a3dfa02 and the link got no image at all.
  // This test refuses the font, so it cannot reproduce the throw — what it can
  // hold is that the card never goes asking for that font.
  for (const id of ["si", "hi", "ta", "th", "ar"]) {
    const { status, png, fonts } = await render(id);
    assert.equal(status, 200, `${id}: the card did not render`);
    assert.ok(png.subarray(0, 4).equals(PNG_MAGIC), `${id}: the answer is not a PNG`);
    assert.deepEqual(fonts, [], `${id}: the card went looking for glyphs it cannot shape`);
  }
});

test("a Korean or English pack's card still draws its name", async () => {
  // Korean asks for Noto Sans KR to draw the name — which is also what shows
  // this probe hears font requests at all.
  const ko = await render("ko");
  assert.equal(ko.status, 200);
  assert.ok(
    ko.fonts.some((f) => f.includes("Noto Sans KR")),
    `the Korean name was not drawn (fonts asked: ${ko.fonts.join(", ") || "none"})`,
  );
  const en = await render("en");
  assert.equal(en.status, 200);
  assert.ok(en.png.subarray(0, 4).equals(PNG_MAGIC));
});

test("a pack with an emoji in its title has a card, drawn without the emoji CDN", async () => {
  // With cdn.jsdelivr.net refused the render used to throw: no picture at all.
  const plain = await render("plain");
  otherAsks = [];
  const emoji = await render("emoji");
  assert.deepEqual(otherAsks, [], "the card asked another host for a picture");
  assert.deepEqual(emoji.fonts, []);
  assert.equal(emoji.status, 200);
  assert.ok(emoji.png.subarray(0, 4).equals(PNG_MAGIC));
  assert.ok(emoji.png.equals(plain.png), "the card is not the one the same words draw");
});

test("the signs that stay in a title are drawn as text, not fetched as pictures", async () => {
  otherAsks = [];
  const signs = await render("signs");
  assert.equal(signs.status, 200);
  assert.ok(signs.png.subarray(0, 4).equals(PNG_MAGIC));
  assert.deepEqual(otherAsks, [], "a sign withoutEmoji keeps was fetched as an emoji");
});

test("a text-presentation selector neither fetches a picture nor leaves a box", async () => {
  // U+FE0E after a sign that stays made the card ask jsdelivr for a9-fe0e.svg
  // and throw; after a heart that goes it stayed behind as a box, with a
  // request to Google Fonts for a face to draw it in.
  for (const [id, same] of [["textSign", "textSignPlain"], ["textHeart", "textHeartPlain"]]) {
    const plain = await render(same);
    otherAsks = [];
    const card = await render(id);
    assert.equal(card.status, 200, id);
    assert.deepEqual(otherAsks, [], `${id}: the card asked another host for a picture`);
    assert.deepEqual(card.fonts, [], `${id}: the card went looking for a glyph`);
    assert.ok(card.png.equals(plain.png), `${id}: the card is not the one the same words draw`);
  }
});
