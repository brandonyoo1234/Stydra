/**
 * The typed tutor mounts each board once (w68, Session 77's note). The rail
 * and the phone sheet both list every message and CSS hides one of them, so a
 * board in both lists was laid out, drawn and driven twice per reply. Now the
 * rail draws boards only while the rail's media query matches, the sheet only
 * while it does not, and the query is read through lib/media-match.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mediaStore } from "../lib/media-match";
import { withoutComments } from "./strip-comments";

const code = withoutComments(readFileSync(new URL("../app/ai-tutor-chrome.tsx", import.meta.url), "utf8"));

const body = (name: string) => {
  const at = code.search(new RegExp(`function ${name}\\(`));
  assert.ok(at >= 0, `${name} is not in the chrome`);
  const next = code.indexOf("\nfunction ", at + 10);
  const nextExport = code.indexOf("\nexport function ", at + 10);
  const ends = [next, nextExport].filter((i) => i > 0);
  return code.slice(at, ends.length ? Math.min(...ends) : undefined);
};

test("the rail and the sheet each read whether the rail is the tutor on screen", () => {
  assert.match(code, /const useRailWide = \(\) => useMediaMatch\(RAIL_MEDIA\)/);
  assert.match(code, /const RAIL_MEDIA = "\(min-width: 48rem\)"/);
  for (const name of ["AISidebar", "MobileAISheet"]) assert.match(body(name), /const railWide = useRailWide\(\);/, `${name} does not read it`);
});

test("a board is mounted in the rail only when wide, in the sheet only when narrow: once", () => {
  const rail = body("AISidebar");
  const sheet = body("MobileAISheet");
  assert.equal([...code.matchAll(/<TutorBoard\b/g)].length, 2, "a third board mount");
  assert.match(rail, /\{msg\.boardId && railWide && \(\s*<TutorBoard\b/, "the rail draws its boards whatever the width");
  assert.match(sheet, /\{msg\.boardId && !railWide && \(\s*<TutorBoard\b/, "the sheet draws its boards whatever the width");
  // The rail's list is not rendered while collapsed, so a collapsed rail draws none either.
  assert.match(rail, /\{!collapsed && \(/);
});

type Listener = () => void;
function fakeWindow(start: boolean) {
  let matches = start;
  const listeners = new Set<Listener>();
  const queries: string[] = [];
  const win = {
    matchMedia: (q: string) => {
      queries.push(q);
      return {
        get matches() { return matches; },
        addEventListener: (_: string, l: Listener) => listeners.add(l),
        removeEventListener: (_: string, l: Listener) => listeners.delete(l),
      } as unknown as MediaQueryList;
    },
  };
  return { win, queries, listeners, set(v: boolean) { matches = v; for (const l of listeners) l(); } };
}

test("the store reads the query now, follows a resize, unsubscribes, and is false on the server", () => {
  const w = fakeWindow(false);
  const s = mediaStore("(min-width: 48rem)", w.win);
  assert.equal(s.getSnapshot(), false);
  assert.equal(s.getServerSnapshot(), false);
  let heard = 0;
  const off = s.subscribe(() => { heard++; });
  w.set(true);
  assert.equal(heard, 1);
  assert.equal(s.getSnapshot(), true, "a widened window is still narrow");
  off();
  assert.equal(w.listeners.size, 0, "the listener outlived its component");
  w.set(false);
  assert.equal(heard, 1);
  assert.ok(w.queries.every((q) => q === "(min-width: 48rem)"));
  // No matchMedia at all (the server, an old webview): never wide, nothing to subscribe to.
  const none = mediaStore("(min-width: 48rem)", {});
  assert.equal(none.getSnapshot(), false);
  none.subscribe(() => {})();
});
