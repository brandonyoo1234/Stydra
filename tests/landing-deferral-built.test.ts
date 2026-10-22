/**
 * `/` as the server sends it: what is deferred, what is drawn with the first
 * screen, and in which mono face.
 *
 * tests/landing-latin-ext-deferred.test.ts reads the page's JSX, so it sees
 * what the source asks for, not what reaches the phone. A style the renderer
 * rewrites or drops, a component outside landing-page.tsx that writes a
 * latin-ext character, or a mono text rendered outside the page's root (where
 * `--font-mono` is still Geist Mono) all pass that scan. This one reads the
 * prerendered .next/server/app/index.html and checks:
 *
 * - every element the page skips while off screen (`content-visibility: auto`)
 *   keeps its box while skipped and has room for its ink, as served;
 * - no latin-ext character is drawn with the first render outside one;
 * - every mono text is under the root that points `--font-mono` at the
 *   device's own faces, and that value names no web font.
 *
 * Whether a deferred piece is really not painted before it nears the screen,
 * and is not clipped once it is, is a question for a real Chrome:
 * `npx tsx scripts/landing-ink.ts` after `npm run build` answers it (see the
 * script's header). This file is its cheap half.
 *
 * It reads the real build, so it runs only when index.html is newer than every
 * source it could have been built from, and says it skipped otherwise. The
 * reader it uses is tested below on documents written by hand, which always
 * run.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { latinExt } from "./latin-ext";

const ROOT = join(import.meta.dirname, "..");
const BUILT = join(ROOT, ".next/server/app/index.html");

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const decode = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** An inline style attribute as { property: value }, properties as written (kebab-case). */
export function parseStyle(attr: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const decl of decode(attr).split(";")) {
    const i = decl.indexOf(":");
    if (i > 0) out[decl.slice(0, i).trim()] = decl.slice(i + 1).trim();
  }
  return out;
}

const attrOf = (attrs: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1];

type Deferred = { tag: string; style: Record<string, string>; text: string };
type Reading = {
  deferred: Deferred[];
  /** Text drawn with the first render: outside every deferred element, scripts, styles and comments. */
  eager: string;
  /** Each mono-classed element, and the `--font-mono` its nearest styled ancestor-or-self sets (null: none, so the theme's). */
  mono: { tag: string; fontMono: string | null; text: string }[];
};

/**
 * Walks the served HTML as tags and text. Not a full parser: it needs only
 * nesting, inline styles and classes, and it closes a tag by popping to the
 * nearest open one of that name, which is what a browser does for the markup
 * React writes.
 */
export function readHtml(html: string): Reading {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "");
  type Open = { tag: string; deferred: Deferred | null; fontMono: string | undefined; mono: Reading["mono"][number] | null };
  const stack: Open[] = [];
  const out: Reading = { deferred: [], eager: "", mono: [] };
  for (const m of body.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>|([^<]+)/g)) {
    const [, close, rawTag, attrs = "", selfClose, text] = m;
    if (text !== undefined) {
      const t = decode(text);
      const d = [...stack].reverse().find((o) => o.deferred)?.deferred;
      if (d) d.text += t;
      else out.eager += t;
      for (const o of stack) if (o.mono) o.mono.text += t;
      continue;
    }
    const tag = rawTag.toLowerCase();
    if (close) {
      const i = stack.map((o) => o.tag).lastIndexOf(tag);
      if (i >= 0) stack.length = i;
      continue;
    }
    const style = parseStyle(attrOf(attrs, "style") ?? "");
    const cls = (attrOf(attrs, "class") ?? "").split(/\s+/);
    const deferred = style["content-visibility"] === "auto" ? { tag, style, text: "" } : null;
    if (deferred) out.deferred.push(deferred);
    const inherited = [...stack].reverse().find((o) => o.fontMono !== undefined)?.fontMono;
    const fontMono = style["--font-mono"] ?? inherited;
    const mono = cls.includes("mono") || cls.includes("font-mono") ? { tag, fontMono: fontMono ?? null, text: "" } : null;
    if (mono) out.mono.push(mono);
    if (!VOID.has(tag) && !selfClose) stack.push({ tag, deferred, fontMono: style["--font-mono"], mono });
  }
  return out;
}

/** What the served page must hold. Returns the problems, so the hand-written cases below can check the rule itself. */
export function problems(r: Reading): string[] {
  const found: string[] = [];
  // Since w69 / has no latin-ext line and no mono text, so neither is required;
  // the rules below still hold for the next one that comes back.
  if (!r.deferred.length && latinExt(r.eager).length) found.push("nothing on / is deferred: the latin-ext line lost content-visibility: auto");
  for (const d of r.deferred) {
    const where = `<${d.tag}> "${d.text.trim().slice(0, 30)}"`;
    if (!/^auto \d/.test(d.style["contain-intrinsic-block-size"] ?? ""))
      found.push(`${where}: skipped with no intrinsic size, it is 0 px tall and the page jumps when it is drawn`);
    const pad = /^(\d*\.?\d+)rem$/.exec(d.style.padding ?? "");
    if (!pad || Number(pad[1]) < 0.25) found.push(`${where}: no padding for its ink, so paint containment clips the glyphs that rise above the line`);
    else if (d.style.margin !== `-${pad[1]}rem`) found.push(`${where}: the ink padding is not taken back by an equal negative margin, so its footprint grows`);
    const stray = Object.keys(d.style).filter((k) => /^(padding|margin)-/.test(k));
    if (stray.length) found.push(`${where}: ${stray.join(", ")} beside the padding/margin pair changes one side of it`);
  }
  const eager = latinExt(r.eager);
  if (eager.length) found.push(`drawn with the first render, outside any deferred element: ${eager.join("")}`);
  for (const m of r.mono) {
    const where = `<${m.tag} class=mono> "${m.text.trim().slice(0, 30)}"`;
    if (m.fontMono === null) found.push(`${where}: outside the page root, so it is drawn in Geist Mono and fetches it`);
    else if (/geist|var\(/i.test(m.fontMono) || !/monospace$/.test(m.fontMono))
      found.push(`${where}: --font-mono is "${m.fontMono}", not the device's own faces`);
  }
  return found;
}

/** The newest source the build could have read. A build older than it is not evidence about this tree. */
function newestSource(): number {
  let newest = 0;
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const s = statSync(p);
      if (s.isDirectory()) walk(p);
      else if (/\.(tsx?|css|json)$/.test(name)) newest = Math.max(newest, s.mtimeMs);
    }
  };
  for (const dir of ["app", "components", "lib"]) walk(join(ROOT, dir));
  for (const f of ["next.config.ts", "package.json"]) if (existsSync(join(ROOT, f))) newest = Math.max(newest, statSync(join(ROOT, f)).mtimeMs);
  return newest;
}

const SYS = "ui-monospace, Menlo, monospace";
const LINE = (extra = "") =>
  `<p class="mono text-sm" style="content-visibility:auto;contain-intrinsic-block-size:auto 1.25rem;padding:0.5rem;margin:-0.5rem${extra}">∫ 2x · eˣ² dx = ?</p>`;
const page = (inner: string, root = `--font-mono:${SYS}`) =>
  `<html><head><style>.x{}</style></head><body><div data-anon-home="true" style="color:var(--text);${root}">` +
  `<span class="mono">stydra — new pack</span><img alt=""/><br><section>${inner}</section></div>` +
  `<script>self.__next_f.push("eˣ²")</script></body></html>`;

test("the reader finds the deferred line, what it holds, and where each mono text gets its face", () => {
  const r = readHtml(page(LINE()));
  assert.equal(r.deferred.length, 1);
  assert.equal(r.deferred[0].text, "∫ 2x · eˣ² dx = ?");
  assert.equal(r.deferred[0].style["contain-intrinsic-block-size"], "auto 1.25rem");
  assert.ok(!r.eager.includes("ˣ"), "a script's copy of the text is not drawn");
  assert.deepEqual(r.mono.map((m) => m.fontMono), [SYS, SYS]);
  assert.deepEqual(problems(r), []);
});

test("the rule refuses a served page that paints early, clips, moves, or reaches Geist Mono", () => {
  // The line drawn with the first screen: its ˣ fetches the latin-ext file.
  const eager = `<p class="mono text-sm">∫ 2x · eˣ² dx = ?</p>`;
  assert.match(problems(readHtml(page(eager))).join("\n"), /nothing on \/ is deferred/);
  assert.match(problems(readHtml(page(eager))).join("\n"), /outside any deferred element: ˣ/);
  // w31's first version: deferred, but with no room for the ∫'s curl.
  const bare = `<p class="mono" style="content-visibility:auto;contain-intrinsic-block-size:auto 1.25rem">eˣ²</p>`;
  assert.match(problems(readHtml(page(bare))).join("\n"), /no padding for its ink/);
  assert.match(problems(readHtml(page(LINE().replace("margin:-0.5rem", "margin:0")))).join("\n"), /equal negative margin/);
  assert.match(problems(readHtml(page(LINE(";margin-bottom:0")))).join("\n"), /margin-bottom beside/);
  assert.match(problems(readHtml(page(LINE().replace(";contain-intrinsic-block-size:auto 1.25rem", "")))).join("\n"), /0 px tall/);
  // The root still on the theme's token, or a mono text outside the root.
  assert.match(problems(readHtml(page(LINE(), ""))).join("\n"), /outside the page root/);
  assert.match(problems(readHtml(page(LINE(), "--font-mono:var(--font-geist-mono), monospace"))).join("\n"), /not the device's own faces/);
  assert.match(
    problems(readHtml(page(LINE()).replace("</body>", `<div><span class="font-mono">2:04</span></div></body>`))).join("\n"),
    /"2:04": outside the page root/,
  );
});

test("the built / defers what it should, as served, and draws its mono text in the device's faces", (t) => {
  if (!existsSync(BUILT)) return t.skip("no build: run `npm run build` first");
  if (statSync(BUILT).mtimeMs < newestSource()) return t.skip("the build is older than the source; run `npm run build` first");
  const r = readHtml(readFileSync(BUILT, "utf8"));
  assert.deepEqual(problems(r), []);
  assert.ok(r.eager.includes("Stydra"), "the reader found none of the page's text, so the check above is vacuous");
});
