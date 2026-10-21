/**
 * The whiteboard renderer (w66): what components/Whiteboard.tsx draws for a
 * laid-out board, read off its server markup.
 *
 * The boards are hand-laid (tests/whiteboard-laid-fixtures.ts), so these pin
 * the renderer alone: every stroke the layout placed comes out as the right
 * element, in the right theme variable, at the right width and exactly where
 * it was put; a stacked fraction stays numerator, bar, denominator; the lines
 * layer is clipped to its region and shifted by the current step; a stroke
 * part-way through is revealed over `pathLength="1"` (a dashed one through a
 * mask); the first render is the first step whole; and the controls carry
 * their names in English and Sinhala and stop at the ends.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadDictionary, translate, type Locale } from "../lib/i18n";
import { BOARD_FONT, STROKE, type LaidBoard, type Stroke } from "../lib/whiteboard/types";
import { BoardSvg, INK, TINT_OPACITY } from "../components/whiteboard/BoardSvg";
import { WhiteboardView } from "../components/whiteboard/WhiteboardView";
import { stepTimeline, frameOf } from "../components/whiteboard/timeline";
import { ALGEBRA, GRAPH, ONE_STEP, TRIANGLE, ALL } from "./whiteboard-laid-fixtures";

type El = { tag: string; attrs: Record<string, string>; text: string; inMask: boolean; at: number };

/** Every path, text and circle in the markup, with its attributes, in order. */
function elements(html: string): El[] {
  const out: El[] = [];
  const re = /<(\/?)(mask|clipPath|path|text|circle)\b([^>]*?)(\/?)>/g;
  let mask = 0;
  let clip = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const [, close, tag, rest, self] = m;
    if (tag === "mask") { mask += close ? -1 : 1; continue; }
    if (tag === "clipPath") { clip += close ? -1 : 1; continue; }
    if (close || clip > 0) continue;
    const attrs: Record<string, string> = {};
    for (const a of rest.matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    let text = "";
    if (tag === "text" && !self) {
      const end = html.indexOf("</text>", re.lastIndex);
      text = html.slice(re.lastIndex, end).replace(/&amp;/g, "&");
    }
    out.push({ tag, attrs, text, inMask: mask > 0, at: m.index });
  }
  return out;
}

const svgOf = (board: LaidBoard, current: number, frame: number[][] | null = null) =>
  renderToStaticMarkup(createElement(BoardSvg, { board, current, frame, reduced: false, uid: "wbT", label: "Whiteboard" }));

/** The strokes a board shows up to `current`, in the order the SVG draws them: figure, then lines. */
function expected(board: LaidBoard, current: number): Stroke[] {
  const shown = board.steps.filter((s) => s.n <= current).flatMap((s) => s.pieces);
  return [...shown.filter((p) => p.layer === "figure"), ...shown.filter((p) => p.layer === "lines")].flatMap((p) => p.strokes);
}

const t = (locale: Locale) => (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
const view = (board: LaidBoard, extra: Record<string, unknown> = {}, locale: Locale = "en") =>
  renderToStaticMarkup(createElement(WhiteboardView, { board, t: t(locale), ...extra }));

// ── the frame ────────────────────────────────────────────────────────────────

test("the viewBox is the board's own size and the aspect ratio is reserved from it", () => {
  for (const [name, board] of Object.entries(ALL)) {
    const html = svgOf(board, 1);
    const open = /<svg\b[^>]*>/.exec(html)?.[0] ?? "";
    assert.match(open, new RegExp(`viewBox="0 0 360 ${board.height}"`), name);
    assert.match(open, new RegExp(`aspect-ratio:360 / ${board.height}`), name);
    assert.match(open, /role="img"/, name);
    assert.match(open, /aria-label="Whiteboard"/, name);
    assert.match(open, /class="block h-auto w-full"/, name);
    assert.ok(open.includes("font-family:") && open.includes("Chalkboard SE"), `${name}: the board is not in BOARD_FONT`);
    assert.ok(BOARD_FONT.startsWith('"Chalkboard SE"'));
  }
  const page = view(GRAPH);
  assert.match(page, /^<div class="mx-auto w-full" style="max-width:520px"/, "the board is not held to 520px");
  assert.match(page, /background:var\(--surface\);border:1px solid var\(--border\);border-radius:16px/);
});

// ── strokes ─────────────────────────────────────────────────────────────────

test("every stroke is drawn whole, as its own element, in its ink variable and STROKE width, exactly where it was laid", () => {
  for (const [name, board] of Object.entries(ALL)) {
    const last = board.steps.length;
    const want = expected(board, last);
    const got = elements(svgOf(board, last)).filter((e) => !e.inMask);
    assert.equal(got.length, want.length, `${name}: ${got.length} elements for ${want.length} strokes`);
    want.forEach((s, i) => {
      const e = got[i];
      const where = `${name} stroke ${i}`;
      if (s.t === "path") {
        assert.equal(e.tag, "path", where);
        assert.equal(e.attrs.d, s.d, where);
        assert.equal(e.attrs.stroke, INK[s.ink], where);
        assert.equal(e.attrs["stroke-width"], String(STROKE[s.weight]), where);
        assert.equal(e.attrs["stroke-linecap"], "round", where);
        assert.equal(e.attrs["stroke-linejoin"], "round", where);
        assert.equal(e.attrs.fill, s.fill === "tint" ? "var(--accent)" : "none", where);
        if (s.fill === "tint") assert.equal(e.attrs["fill-opacity"], String(TINT_OPACITY), where);
        assert.equal(e.attrs["stroke-dashoffset"], undefined, `${where}: a whole stroke still carries a reveal`);
        assert.equal(e.attrs.mask, undefined, where);
      } else if (s.t === "text") {
        assert.equal(e.tag, "text", where);
        assert.equal(e.text, s.text, where);
        assert.equal(e.attrs.x, String(s.x), where);
        assert.equal(e.attrs.y, String(s.y), where);
        assert.equal(e.attrs["font-size"], String(s.size), where);
        assert.equal(e.attrs["text-anchor"], s.anchor, where);
        assert.equal(e.attrs["dominant-baseline"], "alphabetic", where);
        assert.equal(e.attrs.fill, INK[s.ink], where);
        assert.equal(e.attrs["clip-path"], undefined, `${where}: whole text is still wiped`);
      } else {
        assert.equal(e.tag, "circle", where);
        assert.equal(e.attrs.cx, String(s.cx), where);
        assert.equal(e.attrs.cy, String(s.cy), where);
        assert.equal(e.attrs.r, String(s.r), where);
        assert.equal(e.attrs.stroke, INK[s.ink], where);
        assert.equal(e.attrs.fill, s.open ? "var(--surface)" : INK[s.ink], where);
      }
    });
  }
});

test("a stacked fraction is drawn numerator, bar, denominator, and a power raised and small, exactly as typeset", () => {
  const html = svgOf(ALGEBRA, 3);
  assert.ok(html.includes('<g data-piece="s3w">'), "the fraction's line is not drawn as one piece");
  const els = elements(html);
  const num = els.find((e) => e.tag === "text" && e.text === "15" && e.attrs.y === "118");
  const bar = els.find((e) => e.tag === "path" && e.attrs.d === "M 60 124 L 84 124");
  const den = els.find((e) => e.tag === "text" && e.text === "2" && e.attrs.y === "141");
  assert.ok(num && bar && den, "a part of the fraction is missing");
  assert.ok(num.at < bar.at && bar.at < den.at, "the fraction is not drawn numerator, bar, denominator");
  assert.equal(num.attrs["font-size"], "16");
  assert.equal(num.attrs["text-anchor"], "middle");
  assert.equal(den.attrs["font-size"], "16");
  assert.equal(bar.attrs["stroke-width"], String(STROKE.normal));
  assert.equal(bar.attrs.stroke, "var(--text)");
  const power = els.find((e) => e.tag === "text" && e.text === "2" && e.attrs.y === "35");
  assert.ok(power, "the raised power is gone");
  assert.equal(power.attrs["font-size"], "13");
  assert.equal(power.attrs.x, "40.8");
});

test("a dashed path keeps its dashes and is revealed through a mask whose solid copy draws", () => {
  const whole = elements(svgOf(GRAPH, 2)).find((e) => e.attrs.d === "M 300 16 L 300 248")!;
  assert.match(whole.attrs["stroke-dasharray"], /^\d+(\.\d+)? \d+(\.\d+)?$/);
  assert.notEqual(whole.attrs["stroke-dasharray"], "1 1");
  assert.equal(whole.attrs.pathLength, undefined, "pathLength would rescale the dash pattern");

  const tl = stepTimeline(GRAPH.steps[1]);
  const mid = tl.pieces[1][0].start + tl.pieces[1][0].ms / 2;
  const html = svgOf(GRAPH, 2, frameOf(tl, mid));
  const els = elements(html);
  const copy = els.find((e) => e.inMask && e.attrs.d === "M 300 16 L 300 248");
  const seen = els.find((e) => !e.inMask && e.attrs.d === "M 300 16 L 300 248");
  assert.ok(copy && seen, "no mask copy of the dashed path");
  assert.equal(copy.attrs.pathLength, "1");
  assert.equal(copy.attrs["stroke-dasharray"], "1 1");
  assert.equal(copy.attrs["stroke-dashoffset"], "0.5");
  assert.equal(copy.attrs.stroke, "white");
  assert.equal(seen.attrs["stroke-dasharray"], whole.attrs["stroke-dasharray"]);
  const maskId = /^url\(#(.+)\)$/.exec(seen.attrs.mask ?? "")?.[1];
  assert.ok(maskId && html.includes(`<mask id="${maskId}"`), "the dashed path does not point at its mask");
});

test("an open dot is hollow and a closed dot is filled", () => {
  const els = elements(svgOf(GRAPH, 2)).filter((e) => e.tag === "circle");
  const closed = els.find((e) => e.attrs.cx === "140")!;
  const open = els.find((e) => e.attrs.cx === "220")!;
  assert.equal(closed.attrs.fill, "var(--text)");
  assert.equal(open.attrs.fill, "var(--surface)");
  assert.equal(open.attrs.stroke, "var(--accent)");
});

test("the lines layer is clipped to the lines region and moved by the current step's shift", () => {
  for (const [step, shift] of [[1, 0], [2, 0], [3, -34]] as const) {
    const html = svgOf(GRAPH, step);
    assert.match(html, /<clipPath id="wbT-lines"><rect x="16" y="260" width="328" height="204"><\/rect><\/clipPath>/);
    assert.match(html, /<g data-layer="lines" clip-path="url\(#wbT-lines\)">/);
    assert.match(html, new RegExp(`<g data-shift="${shift}" style="transform:translateY\\(${shift}px\\);transition:transform 300ms ease-in-out">`));
    assert.ok(html.indexOf('data-layer="figure"') < html.indexOf('data-layer="lines"'));
  }
  const still = renderToStaticMarkup(createElement(BoardSvg, { board: GRAPH, current: 3, frame: null, reduced: true, uid: "wbT", label: "x" }));
  assert.match(still, /transform:translateY\(-34px\);transition:none/, "reduced motion still eases the shift");
  // The figure is not shifted with the lines.
  assert.doesNotMatch(still, /data-layer="figure"[^>]*translate/);
});

test("part-way through a step: a path half drawn over pathLength 1, text wiped to half its width, later strokes absent, earlier steps whole", () => {
  const tl = stepTimeline(GRAPH.steps[1]);
  const curve = tl.pieces[0][0];
  const html = svgOf(GRAPH, 2, frameOf(tl, curve.start + curve.ms / 2));
  const els = elements(html);
  const c = els.find((e) => e.attrs.d === "M 100 20 Q 180 260 260 20")!;
  assert.equal(c.attrs.pathLength, "1");
  assert.equal(c.attrs["stroke-dasharray"], "1 1");
  assert.equal(c.attrs["stroke-dashoffset"], "0.5");
  // Off the midpoint the direction shows: a quarter drawn leaves three quarters hidden.
  const quarter = elements(svgOf(GRAPH, 2, frameOf(tl, curve.start + curve.ms / 4)));
  const q = quarter.find((e) => e.attrs.d === "M 100 20 Q 180 260 260 20")!;
  assert.equal(q.attrs["stroke-dashoffset"], "0.75", "the reveal runs backwards");
  // Not started yet: the dots, the asymptote and the written line are not in the markup.
  assert.equal(els.filter((e) => e.tag === "circle").length, 0);
  assert.ok(!els.some((e) => e.attrs.d === "M 300 16 L 300 248"));
  assert.ok(!els.some((e) => e.text === "or x = 2"));
  // Step 1 is whole.
  const axis = els.find((e) => e.attrs.d === "M 16 132 L 344 132")!;
  assert.equal(axis.attrs["stroke-dashoffset"], undefined);
  // Step 3 is not drawn at all.
  assert.ok(!html.includes("vertex"));

  const wl = stepTimeline(ONE_STEP.steps[0]);
  const s = wl.pieces[0][0];
  const half = svgOf(ONE_STEP, 1, frameOf(wl, s.start + s.ms / 2));
  const text = elements(half).find((e) => e.tag === "text")!;
  const clip = /^url\(#(.+)\)$/.exec(text.attrs["clip-path"] ?? "")?.[1];
  assert.ok(clip, "half-written text is not wiped");
  const rect = new RegExp(`<clipPath id="${clip}"><rect x="([\\d.-]+)" y="[\\d.-]+" width="([\\d.]+)"`).exec(half);
  assert.ok(rect, "the wipe has no rectangle");
  const pad = 15 * 0.2;
  assert.equal(Number(rect[1]), 16 - pad);
  assert.equal(Number(rect[2]), Math.round((210 * 0.5 + pad) * 1000) / 1000);

  const dots = stepTimeline(GRAPH.steps[1]).pieces[0][1];
  const pop = elements(svgOf(GRAPH, 2, frameOf(tl, dots.start + dots.ms / 2))).find((e) => e.tag === "circle")!;
  assert.ok(Number(pop.attrs.r) > 0 && Number(pop.attrs.r) < 4, "a dot does not pop in");
});

test("every colour on the board is a theme variable", () => {
  const allowed = new Set(["var(--text)", "var(--accent)", "var(--muted)", "var(--surface)", "var(--border)", "none"]);
  for (const [name, board] of Object.entries(ALL)) {
    for (const e of elements(svgOf(board, board.steps.length)).filter((x) => !x.inMask)) {
      for (const a of ["fill", "stroke"]) {
        if (e.attrs[a] !== undefined) assert.ok(allowed.has(e.attrs[a]), `${name}: ${e.tag} ${a}="${e.attrs[a]}"`);
      }
    }
  }
});

// ── the first render ───────────────────────────────────────────────────────

test("the server render is the first step whole and nothing after it", () => {
  const html = view(GRAPH);
  assert.doesNotMatch(html, /stroke-dashoffset|<mask|clip-path="url\(#wb[^"]*-c\)"/, "something is part-drawn on the server");
  const els = elements(html).filter((e) => e.tag !== "path" || !e.inMask);
  assert.equal(els.filter((e) => ["path", "text", "circle"].includes(e.tag) && e.at < html.indexOf("</svg>")).length, expected(GRAPH, 1).length);
  assert.ok(!html.includes("M 100 20 Q 180 260 260 20"), "step 2 is on the first render");
  assert.match(view(GRAPH, { initialStep: 2 }), /M 100 20 Q 180 260 260 20/);
  // Driven: the screen's step, whole.
  const driven = view(GRAPH, { drive: { step: 3, playing: true, fraction: 0.2 } });
  assert.match(driven, /vertex/);
  assert.doesNotMatch(driven, /stroke-dashoffset/);
});

// ── controls ─────────────────────────────────────────────────────────────────

const buttons = (html: string) => [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({ open: m[1], inner: m[2] }));

for (const locale of ["en", "si"] as const) {
  test(`four controls, named in ${locale}, each 44 x 44 with a drawn glyph, and where the student is`, async () => {
    await loadDictionary(locale);
    const T = t(locale);
    const html = view(ALGEBRA, {}, locale);
    const bs = buttons(html);
    assert.equal(bs.length, 4);
    const labels = bs.map((b) => /aria-label="([^"]*)"/.exec(b.open)?.[1]);
    assert.deepEqual(labels, [T("whiteboard.previous"), T("whiteboard.play"), T("whiteboard.next"), T("whiteboard.replay")]);
    if (locale === "si") for (const l of labels) assert.match(l ?? "", /[඀-෿]/, `"${l}" is not in Sinhala`);
    for (const b of bs) {
      assert.match(b.open, /class="[^"]*\bh-11\b[^"]*\bw-11\b/, "a control is under 44px");
      assert.match(b.open, /type="button"/);
      assert.match(b.inner, /^<svg[^>]*aria-hidden="true"/, "a control's glyph is not a hidden drawing");
      assert.doesNotMatch(b.inner.replace(/<[^>]*>/g, ""), /\S/, "a control carries text glyphs");
    }
    assert.match(bs[1].open, /aria-pressed="false"/);
    const svg = /<svg viewBox[^>]*>/.exec(html)?.[0] ?? "";
    assert.ok(svg.includes(`aria-label="${T("whiteboard.label")}"`));
    assert.match(html, new RegExp(`<p [^>]*aria-live="polite">${T("whiteboard.stepOf", { n: 1, total: 4 })}</p>`));
  });
}

test("previous is disabled on step 1, next on the last, both on a one-step board", () => {
  const disabled = (html: string) => buttons(html).map((b) => /\bdisabled=""/.test(b.open));
  assert.deepEqual(disabled(view(ALGEBRA)), [true, false, false, false]);
  assert.deepEqual(disabled(view(ALGEBRA, { initialStep: 2 })), [false, false, false, false]);
  assert.deepEqual(disabled(view(ALGEBRA, { initialStep: 4 })), [false, false, true, false]);
  assert.deepEqual(disabled(view(ONE_STEP)), [true, false, true, false]);
  assert.match(view(ONE_STEP), />Step 1 of 1</);
  assert.match(view(ALGEBRA, { initialStep: 9 }), />Step 4 of 4</, "a step past the end is not clamped");
});

test("a hidden ordered list reads every step's words and written line; not-to-scale says so under the board", () => {
  const html = view(ALGEBRA);
  const list = /<ol class="sr-only">([\s\S]*?)<\/ol>/.exec(html)?.[1] ?? "";
  const items = [...list.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]);
  assert.equal(items.length, 4);
  ALGEBRA.steps.forEach((s, i) => assert.ok(items[i].startsWith(s.say), `step ${s.n}'s words are not read`));
  assert.ok(items[1].endsWith("2x = 15"));
  assert.doesNotMatch(html, /data-not-to-scale/);
  assert.match(view(TRIANGLE), /<p class="mt-1 text-xs" style="color:var\(--muted\)" data-not-to-scale="">Not to scale<\/p>/);
});
