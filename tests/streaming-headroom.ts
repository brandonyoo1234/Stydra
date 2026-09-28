/**
 * How many of a prerendered page's bytes React counts before it decides
 * whether a Suspense boundary is sent inline or held back.
 *
 * React's server renderer sends a completed boundary in place only while the
 * running byte count stays inside its progressive chunk. Past that, the
 * boundary goes out "outlined": the fallback in its place, and the content at
 * the end of the document in a `<div hidden id="S:…">` that a script moves in
 * once the JavaScript runs. For /auth that boundary is the whole page — the
 * email field included — so crossing the line puts the prerendered form
 * behind the script it was prerendered to not need.
 *
 * Every line number below is in the installed
 * node_modules/next/dist/compiled/react-dom/cjs/react-dom-server.node.production.js
 * (React 19.3.0-canary-3f0b9e61-20260317). The runtime Next prerenders with,
 * next/dist/compiled/next-server/app-page-turbo.runtime.prod.js, bundles the
 * same version, and its request constructor reads
 * `progressiveChunkSize=void 0===n?12800:n`.
 *
 * - 4110-4111: `progressiveChunkSize = void 0 === progressiveChunkSize ? 12800 : …`.
 *   Next passes one for server-inserted HTML only
 *   (next/dist/server/app-render/make-get-server-inserted-html.js:80, 1024*1024),
 *   never for the page, so the page's is 12,800.
 * - 6808-6813: a completed boundary is outlined when it is eligible and
 *   `flushedByteSize + boundary.byteSize > request.progressiveChunkSize`;
 *   6824 otherwise sends it inline and adds its bytes to the count.
 * - 4053-4059: eligible means more than 500 bytes (or suspensey, or deferred).
 * - 6976: the count starts at `request.byteSize`, which 6365-6374 build from
 *   every finished segment outside a boundary — the root's, including the
 *   whole root after the boundary, and the head's own children, but not the
 *   hoisted metas and links, nor anything Next inserts around React (its
 *   noModule polyfill, make-get-server-inserted-html.js:28, sits in <head>
 *   and is not counted).
 * - 5264-5269 and 5366-5391: a boundary big enough to be eligible has its
 *   fallback rendered too, and the fallback's segment is counted against the
 *   PARENT — at the root, into `request.byteSize`. So the fallback costs bytes
 *   even when it is never sent, and it is the one term the HTML does not show.
 *
 * Calibrated against real builds of /auth (2026-09-28) by padding the page
 * with an N-byte attribute ahead of the email field, and sizing the unsent
 * fallback at its real 80-byte paragraph: this module's count of 12,790 bytes
 * built inline, and 12,802 outlined (and that build's fallback, visible once
 * outlined, is 1,607 bytes — the size the count had given it). The test sizes
 * the paragraph with an allowance instead, so the headroom it reports errs
 * short, by 48 bytes.
 */

export const PROGRESSIVE_CHUNK_SIZE = 12_800;
/** 4053-4059: a boundary at or under this many bytes is never outlined and never has its fallback rendered. */
export const OUTLINE_ELIGIBLE_OVER = 500;

const bytes = (s: string) => Buffer.byteLength(s, "utf8");

/** React's boundary and activity markers, and the templates flushing writes for pending and client-rendered ones: none of it is segment content. */
const MARKERS = /<!--(?:\$\??!?|\/\$|&|\/&)-->|<template id="B:[^"]*"><\/template>|<template data-dgst="[^"]*"(?: [^>]*)?><\/template>/g;
const stripMarkers = (s: string) => s.replace(MARKERS, "");

/** Where the shell's content ends: React's shell-time script, its bootstrap, the outlined content, or Next's flight data — whichever comes first. */
export function shellEnd(html: string, from: number): number {
  const ends = [
    html.indexOf("<script>requestAnimationFrame(function(){$RT=", from),
    html.indexOf(' id="_R_"', from) >= 0 ? html.lastIndexOf("<script", html.indexOf(' id="_R_"', from)) : -1,
    html.indexOf('<div hidden id="S:', from),
    html.indexOf("<script>self.__next_f", from),
    html.indexOf("</body>", from),
  ].filter((i) => i >= from);
  return ends.length ? Math.min(...ends) : html.length;
}

export type Boundary = {
  /** `$` sent inline and complete, `$?` pending (its fallback shows), `$!` rendered on the client (its fallback shows). */
  kind: "$" | "$?" | "$!";
  /** Index of the opening marker, and of the character after the closing one. */
  start: number;
  end: number;
  /** Index just past the opening marker, and of the closing marker. */
  contentStart: number;
  contentEnd: number;
  /** Nearest enclosing boundary's index in the list, or null at the root. */
  parent: number | null;
  /**
   * Segment bytes that belong to this boundary and no other: its content
   * minus every inline boundary nested in it. A nested pending or
   * client-rendered boundary shows its fallback, and a fallback is counted
   * against its parent (5269), so that stays in.
   */
  ownBytes: number;
};

/** Every Suspense boundary between `from` and `to`, outermost first, with what each owns. */
export function boundaries(html: string, from: number, to: number): Boundary[] {
  const out: Boundary[] = [];
  const stack: number[] = [];
  const re = /<!--(\$\??!?|\/\$)-->/g;
  re.lastIndex = from;
  for (let m = re.exec(html); m && m.index < to; m = re.exec(html)) {
    if (m[1] === "/$") {
      const i = stack.pop();
      if (i === undefined) throw new Error(`a boundary closes at ${m.index} that never opened`);
      out[i].contentEnd = m.index;
      out[i].end = m.index + m[0].length;
    } else {
      out.push({
        kind: m[1] as Boundary["kind"],
        start: m.index,
        end: -1,
        contentStart: m.index + m[0].length,
        contentEnd: -1,
        parent: stack.length ? stack[stack.length - 1] : null,
        ownBytes: 0,
      });
      stack.push(out.length - 1);
    }
  }
  if (stack.length) throw new Error(`${stack.length} boundary(ies) never close before ${to}`);
  for (const [i, b] of out.entries()) {
    let own = html.slice(b.contentStart, b.contentEnd);
    // Cut nested inline boundaries out, innermost first so indices hold.
    const nested = out
      .filter((c, j) => c.parent === i && c.kind === "$" && j !== i)
      .sort((a, z) => z.start - a.start);
    for (const c of nested) own = own.slice(0, c.start - b.contentStart) + own.slice(c.end - b.contentStart);
    b.ownBytes = bytes(stripMarkers(own));
  }
  return out;
}

/** The chain of boundaries around `at`, innermost first. */
export function enclosing(list: Boundary[], at: number): Boundary[] {
  return list.filter((b) => b.contentStart <= at && at < b.contentEnd).sort((a, z) => z.start - a.start);
}

export type Count = {
  /** Inline scripts in <head>: the layout's children, counted; hoisted tags and Next's insertions are not. */
  head: number;
  /** Everything in <body> up to the end of the shell, markers out: the root and every inline boundary. */
  body: number;
  /** The fallbacks React rendered and counted but did not send. */
  fallbacks: number;
  total: number;
  /** Inline boundaries big enough to have had a fallback rendered that `fallbackOf` could not size. */
  unsized: Boundary[];
};

/**
 * The count React holds when it decides an inline boundary, rounded up: it
 * takes every inline boundary in the shell, not only those flushed before the
 * one being decided, so where it is wrong it is wrong toward less room.
 */
export function countedBytes(html: string, fallbackOf: (b: Boundary) => number | null): Count {
  const headOpen = html.indexOf("<head");
  const headClose = html.indexOf("</head>");
  if (headOpen < 0 || headClose < 0) throw new Error("no <head>");
  let head = 0;
  for (const m of html.slice(headOpen, headClose).matchAll(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/g)) head += bytes(m[0]);
  const bodyTag = /<body\b[^>]*>/.exec(html.slice(headClose));
  if (!bodyTag) throw new Error("no <body>");
  const bodyStart = headClose + bodyTag.index + bodyTag[0].length;
  const end = shellEnd(html, bodyStart);
  const body = bytes(stripMarkers(html.slice(bodyStart, end)));
  let fallbacks = 0;
  const unsized: Boundary[] = [];
  for (const b of boundaries(html, bodyStart, end)) {
    if (b.kind !== "$" || b.ownBytes <= OUTLINE_ELIGIBLE_OVER) continue;
    const f = fallbackOf(b);
    if (f === null) unsized.push(b);
    else fallbacks += f;
  }
  return { head, body, fallbacks, total: head + body + fallbacks, unsized };
}
