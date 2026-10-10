/**
 * The picture a pack's link previews with — the share link's and the invite
 * link's, which are one card now (lib/og-pack-card.tsx).
 *
 * Two things were wrong, and each was only visible in a chat:
 *
 * 1. `/invite/[token]` had no opengraph-image. Its head named the pack —
 *    `Join “Glycolysis basics” — 12 flashcards` — and the picture under that
 *    title was the homepage's "Stop re-reading. Start remembering.", so every
 *    classmate invite unfurled as a marketing banner.
 * 2. The card's headline broke at spaces and nowhere else. A pack made from an
 *    uploaded file often keeps the file's name, and a name with underscores
 *    and no spaces was drawn as one line that left the canvas, cut mid-letter
 *    at the right edge.
 *
 * So this file renders the cards — through the routes' own default exports,
 * against a stub PostgREST, with every other host refused — and reads the
 * pixels: the second defect is a statement about where the ink is, and a regex
 * over a style object would pass a card that still ran off the edge.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import { inflateSync } from "node:zlib";
import { PACK_CARD_PITCH, PACK_CARD_SIZE, PACK_HEADLINE_STYLE } from "../lib/og-pack-card";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const SHARE = "app/share/[share_id]/opengraph-image.tsx";
const INVITE = "app/invite/[token]/opengraph-image.tsx";
const CARD = "lib/og-pack-card.tsx";
const src = (rel: string) => (existsSync(join(ROOT, rel)) ? withoutComments(readFileSync(join(ROOT, rel), "utf8")) : "");

// ── a stub PostgREST: packs by share id, invitations by token ──────────────

const OWNER = "00000000-0000-4000-8000-0000000000aa";
/** A filename nobody retitled: one unbreakable run, far wider than the card. */
const ONE_WORD = "Pneumonoultramicroscopicsilicovolcanoconiosis_and_other_respiratory_conditions_final_exam_review_2026.pdf";
const WORDS =
  "Chapter 14 Lecture Notes: Pharmacokinetics and Pharmacodynamics of Antiarrhythmic Drugs, Electrophysiological Classification (Vaughan Williams) and Clinical Applications";

const PACKS: Record<string, { title: string; cards: number }> = {
  short: { title: "Glycolysis basics", cards: 12 },
  one: { title: "One card", cards: 1 },
  word: { title: ONE_WORD, cards: 8 },
  words: { title: WORDS, cards: 8 },
  si: { title: "ජීව විද්‍යාව - සෛල ව්‍යුහය", cards: 5 },
  secret: { title: "Zebrafish neurulation week nine", cards: 31 },
  // A title with an emoji in it, the same words without one, and a title that
  // is nothing else. The last has the Sinhala pack's count, so the two cards
  // that cannot draw a name can be held against each other.
  emoji: { title: "Biology 🧬 finals", cards: 12 },
  plain: { title: "Biology finals", cards: 12 },
  // One Twemoji 14.0.2 has no picture for (Unicode 15), a family joined with
  // ZWJ, a flag, a keycap and a hand with a skin tone.
  emojis: { title: "🫨 Biology 👨‍👩‍👧 🇰🇷 finals 👍🏽 3️⃣", cards: 12 },
  plains: { title: "Biology finals 3", cards: 12 },
  allemoji: { title: "🧬🔥 ✨", cards: 5 },
};

/** token → [pack, expiry, who minted it]. */
const INVITES: Record<string, [keyof typeof PACKS, string, string]> = {
  live: ["short", "2099-01-01T00:00:00Z", OWNER],
  liveone: ["one", "2099-01-01T00:00:00Z", OWNER],
  liveword: ["word", "2099-01-01T00:00:00Z", OWNER],
  livesi: ["si", "2099-01-01T00:00:00Z", OWNER],
  liveemoji: ["emoji", "2099-01-01T00:00:00Z", OWNER],
  liveplain: ["plain", "2099-01-01T00:00:00Z", OWNER],
  liveemojis: ["emojis", "2099-01-01T00:00:00Z", OWNER],
  liveplains: ["plains", "2099-01-01T00:00:00Z", OWNER],
  liveallemoji: ["allemoji", "2099-01-01T00:00:00Z", OWNER],
  // Three ways a link is over, each pointing at a pack with a name worth
  // leaking: past its date, and minted by somebody who does not own the pack.
  expired: ["secret", "2020-01-01T00:00:00Z", OWNER],
  forged: ["secret", "2099-01-01T00:00:00Z", "00000000-0000-4000-8000-0000000000bb"],
};

const packRow = (key: string) => {
  const p = PACKS[key];
  const flashcards = Array.from({ length: p.cards }, (_, i) => ({ question: `q${i}`, answer: `a${i}` }));
  return { id: 7, user_id: OWNER, title: p.title, flashcards, study_guide: [], key_concepts: [] };
};

const server: Server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://stub");
  const single = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
  const eq = (name: string) => (url.searchParams.get(name) ?? "").replace(/^eq\./, "");
  res.setHeader("content-type", "application/json");
  const none = () => {
    if (!single) return void res.end("[]");
    res.statusCode = 406;
    res.end(JSON.stringify({ code: "PGRST116", message: "no rows", details: "", hint: null }));
  };
  if (url.pathname.endsWith("/pack_invites")) {
    const hit = INVITES[eq("token")];
    if (!hit) return none();
    const row = { pack_id: 7, expires_at: hit[1], created_by: hit[2], packs: packRow(hit[0]) };
    return void res.end(JSON.stringify(single ? row : [row]));
  }
  if (url.pathname.endsWith("/packs")) {
    const key = eq("share_id");
    if (!(key in PACKS)) return none();
    return void res.end(JSON.stringify(single ? packRow(key) : [packRow(key)]));
  }
  none();
});

/** Every font Satori asked Google for, by family. Always refused. */
let fontAsks: string[] = [];
/** Every address a render asked for that is not the stub. Always refused. */
let asked: string[] = [];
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
    // http(s) only: the renderer also "fetches" its own built-in face from a
    // data: URL, once per process, and that is not the network.
    if (/^https?:$/.test(url.protocol)) asked.push(`${url.hostname}${url.pathname}`);
    if (url.hostname === "fonts.googleapis.com") fontAsks.push(url.searchParams.get("family") ?? url.search);
    throw new Error(`no network in tests: ${url.hostname}`);
  }) as typeof fetch;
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

// ── rendering, and reading what was rendered ───────────────────────────────

type Card = { status: number; type: string | null; png: Buffer };

async function render(route: string, params: Record<string, string>): Promise<Card> {
  assert.ok(existsSync(join(ROOT, route)), `${route} is not there — the link has no card of its own`);
  const { default: Image } = await import(`../${route}`);
  const res: Response = await Image({ params: Promise.resolve(params) });
  return { status: res.status, type: res.headers.get("content-type"), png: Buffer.from(await res.arrayBuffer()) };
}
const shareCard = (share_id: string) => render(SHARE, { share_id });
const inviteCard = (token: string) => render(INVITE, { token });

type Pixels = { width: number; height: number; bright: (x: number, y: number) => boolean };

/**
 * Decode an 8-bit truecolour PNG far enough to ask whether a pixel is ink.
 *
 * By hand, with zlib: the suite has no image library of its own and this is
 * forty lines. "Bright" is the headline's near-white and its anti-aliased
 * edges; the page, its gradients, the muted line and the green pill are all
 * well under it.
 */
function decode(png: Buffer): Pixels {
  assert.equal(png.subarray(1, 4).toString("latin1"), "PNG", "the answer is not a PNG");
  let at = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const data: Buffer[] = [];
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const type = png.subarray(at + 4, at + 8).toString("latin1");
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      assert.equal(body[8], 8, "not an 8-bit PNG — this reader does not know it");
      channels = body[9] === 6 ? 4 : body[9] === 2 ? 3 : 0;
      assert.ok(channels, `colour type ${body[9]} — this reader does not know it`);
      assert.equal(body[12], 0, "an interlaced PNG — this reader does not know it");
    }
    if (type === "IDAT") data.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? out[y * stride + i - channels] : 0;
      const b = y > 0 ? out[(y - 1) * stride + i] : 0;
      const c = y > 0 && i >= channels ? out[(y - 1) * stride + i - channels] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const predicted = [0, a, b, (a + b) >> 1, paeth][filter];
      out[y * stride + i] = (line[i] + predicted) & 0xff;
    }
  }
  return {
    width,
    height,
    bright: (x, y) => out[y * stride + x * channels] + out[y * stride + x * channels + 1] + out[y * stride + x * channels + 2] > 600,
  };
}

/** The card's side padding, from the drawing: `padding: "72px 80px"`. */
const SIDE = 80;

/** One line of headline, from the drawing: 68 px at a line height of 1.08. */
const LINE = 68 * 1.08;

/**
 * Where the headline's ink is: its edges, and how many lines it sits on.
 *
 * Lines are counted from the ink's height rather than from gaps between rows:
 * a descender on one line and an ascender on the next share rows at this line
 * height, so there is not always a gap to count. One line's ink is under one
 * line tall and n lines' is between n-1 and n, so the ceiling is the count.
 */
function ink(px: Pixels): { left: number; right: number; lines: number; inPadding: number } {
  let left = px.width;
  let right = -1;
  let top = -1;
  let bottom = -1;
  let inPadding = 0;
  // From 150 down: the wordmark beside the logo is near-white too, and it is
  // in the top band, which no headline reaches.
  for (let y = 150; y < px.height; y++) {
    for (let x = 0; x < px.width; x++) {
      if (!px.bright(x, y)) continue;
      if (top < 0) top = y;
      bottom = y;
      if (x < left) left = x;
      if (x > right) right = x;
      if (x < SIDE || x >= px.width - SIDE) inPadding++;
    }
  }
  assert.ok(top >= 0, "the card has no headline on it at all");
  return { left, right, lines: Math.ceil((bottom - top + 1) / LINE), inPadding };
}

// ── 1. the invite link has a card of its own, and the head lets it through ──

test("an invite link draws its own card, the size and kind the share link's is", async () => {
  const card = await inviteCard("live");
  assert.equal(card.status, 200);
  assert.equal(card.type, "image/png");
  const px = decode(card.png);
  assert.deepEqual([px.width, px.height], [1200, 630]);

  const invite = await import(`../${INVITE}`);
  const share = await import(`../${SHARE}`);
  assert.deepEqual(invite.size, share.size);
  assert.deepEqual(invite.size, PACK_CARD_SIZE);
  assert.equal(invite.contentType, share.contentType);
  assert.ok(typeof invite.alt === "string" && invite.alt.length > 0, "the card has no alt text");
  // Neither names a runtime: both read through the service-role client, on node.
  assert.equal(invite.runtime, share.runtime);
});

test("the card names the pack: a different invitation is a different picture", async () => {
  const [a, b, c] = [await inviteCard("live"), await inviteCard("liveone"), await inviteCard("liveword")];
  assert.ok(!a.png.equals(b.png), "two packs' invites drew the same card");
  assert.ok(!a.png.equals(c.png), "two packs' invites drew the same card");
  // And the same invitation is the same picture — nothing in it is a clock.
  assert.ok(a.png.equals((await inviteCard("live")).png), "one invite drew two different cards");
});

test("a dead invite's card names no pack", async () => {
  // Four links that are over. Two of them point at a real pack with a title:
  // one past its date, one minted by somebody who does not own the pack. If
  // any byte of that pack reached the card, those two would differ from the
  // token nobody has ever issued. They are the same picture.
  const unknown = await inviteCard("nope");
  assert.equal(unknown.status, 200, "a dead link still gets a picture");
  for (const token of ["expired", "forged", "x".repeat(65)]) {
    const dead = await inviteCard(token);
    assert.equal(dead.status, 200);
    assert.ok(dead.png.equals(unknown.png), `${token.slice(0, 8)}: a dead invite's card is not the generic one`);
  }
  assert.ok(!unknown.png.equals((await inviteCard("live")).png), "a live invite drew the generic card");
});

test("the invite card reads the invitation through the route's own checks", () => {
  const code = src(INVITE);
  assert.match(code, /import \{ readInvite \} from "@\/lib\/invite-read";/);
  assert.match(code, /await readInvite\(token\)/);
  // No database of its own: a `.from(` here is a second, looser copy of the
  // length cap, the expiry and the owner check.
  assert.doesNotMatch(code, /\.from\(|adminClient|pack_invites|createClient/, "the card reads the invite table itself");
  assert.doesNotMatch(code, /authorization|Bearer/i);
  // The title and the count, the two things the head takes. The card sample
  // the route also sends is the page's, and a preview image outlives the link.
  assert.doesNotMatch(code, /previewCards/, "the card is reading the card sample");
  assert.match(code, /const live = invite\.status === "ok" \? invite : null;/);
  assert.deepEqual(
    [...new Set([...code.matchAll(/\b(?:invite|live)\.(\w+)/g)].map((m) => m[1]))].sort(),
    ["cardCount", "status", "title"],
    "the card reads something else off the invitation",
  );
  // The same naming rules as the share card.
  assert.match(code, /packName\(live\.title\)/);
  assert.match(code, /const plain = name \? withoutEmoji\(name\) : "";/);
  assert.match(code, /needsScriptFallback\(plain\)/);
  assert.match(code, /clampToWidth\(headline, PACK_HEADLINE_COLUMNS\)/);
  // An answer about a token is never kept (app/invite/[token]/page.tsx).
  assert.match(code, /export const dynamic = "force-dynamic";/);
});

test("a name the renderer cannot shape is not drawn, and the invite keeps its count", async () => {
  // Sinhala has no font here and no shaping engine: the share card falls back
  // to the pitch, and the invite says what the link is instead of drawing boxes.
  fontAsks = [];
  const si = await inviteCard("livesi");
  assert.equal(si.status, 200);
  assert.deepEqual(fontAsks, [], "the card went looking for glyphs it cannot shape");
  assert.ok(!si.png.equals((await inviteCard("nope")).png), "a live invite with a Sinhala title drew the dead-link card");
  const { lines } = ink(decode(si.png));
  assert.equal(lines, 1, "the fallback headline is one line");
});

test("the invite's head leaves the picture to the card, live or dead", async () => {
  const { generateMetadata } = await import("../app/invite/[token]/layout");
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const token of ["live", "nope"]) {
      const meta = await generateMetadata({ params: Promise.resolve({ token }) });
      // Absent, not undefined: Next tests the key with `hasOwnProperty`, and a
      // head that names images — the site card, as this one did — has its
      // segment's generated card discarded.
      for (const [where, block] of [["openGraph", meta.openGraph], ["twitter", meta.twitter]] as const) {
        assert.ok(block, `${token}: no ${where} block`);
        assert.ok(
          !Object.prototype.hasOwnProperty.call(block, "images"),
          `${token}: the head names ${where}.images, so the invite's own card is discarded`,
        );
      }
      // And nothing else about the head moved.
      assert.equal(meta.openGraph?.url, `https://stydra.xyz/invite/${token}`);
      assert.equal((meta.twitter as { card?: string }).card, "summary_large_image");
      assert.deepEqual(meta.robots, { index: false, follow: true });
    }
    const live = await generateMetadata({ params: Promise.resolve({ token: "live" }) });
    assert.equal(live.title, "Join “Glycolysis basics” — 12 flashcards");
  } finally {
    console.error = quiet;
  }
});

// ── 2. one drawing ─────────────────────────────────────────────────────────

test("both links draw through the one card", () => {
  for (const route of [SHARE, INVITE]) {
    const code = src(route);
    assert.match(code, /import \{[^}]*\bpackCard\b[^}]*\} from "@\/lib\/og-pack-card";/, `${route} does not import the card`);
    assert.match(code, /new ImageResponse\(packCard\(\{ eyebrow: "[^"]+", headline: clamped, meta \}\), size\)/, route);
    // No drawing of its own: a second copy of the layout is how one card gets
    // a fix the other does not.
    assert.doesNotMatch(code, /<div|style=|#[0-9A-Fa-f]{6}\b/, `${route} draws something itself`);
  }
  // Satori throws on an element with several children and no `display`; the
  // three lines are single string children, each in its own element.
  const card = src(CARD);
  for (const line of ["eyebrow", "headline", "meta"]) {
    assert.match(card, new RegExp(`>\\{${line}\\}</div>`), `the card no longer draws its ${line} as a single child`);
  }
  assert.match(card, /<div style=\{PACK_HEADLINE_STYLE\}>\{headline\}<\/div>/);
});

test("the share card's dead link still pitches, through the shared words", async () => {
  assert.equal(PACK_CARD_PITCH, "Turn any notes into a study pack");
  const dead = await shareCard("nope");
  assert.equal(dead.status, 200);
  assert.ok(!dead.png.equals((await shareCard("short")).png));
});

// ── 3. a title with no space in it stays inside the card ───────────────────

test("the headline may break inside a run that is wider than the column", () => {
  // `break-word`, which leaves a title of ordinary words wrapping where it
  // did; `break-all` would split the last word of every line.
  assert.equal(PACK_HEADLINE_STYLE.wordBreak, "break-word");
});

test("a one-word title is drawn inside the card's padding, on both links", async () => {
  for (const [what, card] of [
    ["share", await shareCard("word")],
    ["invite", await inviteCard("liveword")],
  ] as const) {
    assert.equal(card.status, 200);
    const px = decode(card.png);
    const { left, right, lines, inPadding } = ink(px);
    assert.equal(inPadding, 0, `${what}: ${inPadding} pixels of headline are in the side padding (ink runs ${left}–${right} of ${px.width})`);
    assert.ok(right < px.width - SIDE, `${what}: the headline reaches x=${right}`);
    assert.ok(left >= SIDE, `${what}: the headline starts at x=${left}`);
    // Wrapped, not shrunk to nothing or dropped: more than one line, and no
    // more than the four the clamp was drawn around.
    assert.ok(lines >= 2 && lines <= 4, `${what}: the one-word title sits on ${lines} lines`);
  }
});

test("a title of ordinary words still wraps between its words", async () => {
  // The guard on the fix: the long title's ink stays in the column too, on
  // the four lines it always took, and a short one is still one line.
  const long = ink(decode((await shareCard("words")).png));
  assert.equal(long.inPadding, 0);
  assert.ok(long.lines >= 3 && long.lines <= 4, `the long title sits on ${long.lines} lines`);
  const short = ink(decode((await shareCard("short")).png));
  assert.equal(short.lines, 1);
  assert.equal(short.inPadding, 0);
});

// ── 4. an emoji in the title is not a request to somebody else's CDN ────────

test("a title with an emoji in it is drawn from this process alone, on both links", async () => {
  // next/og draws an emoji by fetching its picture from cdn.jsdelivr.net at
  // render time, awaited outside any try. With that host refused — as it is
  // here, and as it is whenever the CDN is down — the render threw and the
  // link had no picture; a 404 (any emoji newer than the pinned Twemoji) left
  // a hole in the title. So the card is the one the same words draw.
  for (const [what, card, name] of [
    ["share", shareCard, ["emoji", "plain", "emojis", "plains"]],
    ["invite", inviteCard, ["liveemoji", "liveplain", "liveemojis", "liveplains"]],
  ] as const) {
    for (const [withEmoji, without] of [
      [name[0], name[1]],
      [name[2], name[3]],
    ]) {
      const plain = await card(without);
      asked = [];
      const drawn = await card(withEmoji);
      assert.deepEqual(asked, [], `${what}/${withEmoji}: the card asked the network for something`);
      assert.equal(drawn.status, 200);
      assert.equal(drawn.type, "image/png");
      // Byte for byte: no gap where the emoji was, no second space.
      assert.ok(drawn.png.equals(plain.png), `${what}/${withEmoji}: not the card the same words draw`);
      assert.equal(ink(decode(drawn.png)).lines, 1);
    }
  }
});

test("a title that is nothing but emoji draws the headline a name it cannot draw gets", async () => {
  asked = [];
  const invite = await inviteCard("liveallemoji");
  const share = await shareCard("allemoji");
  assert.deepEqual(asked, []);
  // The Sinhala pack has the same count, and its name is not drawn either:
  // "Join this study pack" on the invite, the pitch on the share link.
  assert.ok(invite.png.equals((await inviteCard("livesi")).png), "the invite did not fall back to its own headline");
  assert.ok(share.png.equals((await shareCard("si")).png), "the share card did not fall back to the pitch");
  assert.ok(!invite.png.equals((await inviteCard("nope")).png), "an all-emoji title drew the dead-link card");
});

test("the page beside the card still carries the emoji", async () => {
  // The head's title is drawn by the reader's phone, which has the font.
  const { generateMetadata } = await import("../app/invite/[token]/layout");
  const meta = await generateMetadata({ params: Promise.resolve({ token: "liveemoji" }) });
  assert.match(String(meta.title), /Biology 🧬 finals/);
});
