/**
 * The desktop tutor panel's mic, beside a pack, waits to prefetch /voice-tutor
 * until the pack's own reads are done — or NAV_HOLD_MAX_MS, whichever is first.
 *
 * tests/pack-prefetch used to check this by reading the source for
 * `prefetch={prefetch}`. Here the real panel is called, as React would call it,
 * under a pathname, and the `prefetch` read off the Link it actually returns:
 * `false` while the hold is on, Next's default (`undefined`) once it lets go,
 * and the default from the start on a screen with nothing to wait for. The
 * release is the max-wait timer, run on node's mock clock: with no window there
 * is no idle callback, so the other way out never fires here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import Link from "next/link";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";

import { hookHost, elements } from "./hook-host";
import type { AISidebar as Panel, AITutor } from "../app/ai-tutor-chrome";
import { NAV_HOLD_MAX_MS } from "../lib/nav-prefetch";

// The chrome's module graph builds a browser Supabase client when it loads.
// Nothing listens here, and nothing in the panel asks it anything — the fetch
// below fails the test if that ever changes.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "not-a-real-key";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "not-a-real-key";
globalThis.fetch = (async (input: RequestInfo | URL) => {
  throw new Error(`the tutor panel made a request: ${String(input)}`);
}) as typeof fetch;
let AISidebar: typeof Panel;
test.before(async () => {
  ({ AISidebar } = await import("../app/ai-tutor-chrome"));
});

const noop = () => {};
const tutor = {
  messages: [], input: "", setInput: noop, loading: false, packs: [], packsFailed: false, retryPacks: noop,
  sendMessage: noop, t: (key: string) => key, canHear: false, listening: false, speaking: false,
  startListening: noop, stopListening: noop, stopSpeaking: noop,
} as unknown as AITutor;
type Props = Parameters<typeof Panel>[0];
const props: Props = { tutor, collapsed: false, setCollapsed: noop };

/** The panel at `pathname`, and the mic's `prefetch` as last drawn. */
function panel(pathname: string) {
  const host = hookHost((p: Props) => AISidebar(p), new Map<unknown, unknown>([[PathnameContext, pathname]]));
  const mic = () => {
    const found = [...elements(host.last)].filter((e) => e.type === Link && e.props.href === "/voice-tutor");
    assert.equal(found.length, 1, "the panel no longer draws one mic link to /voice-tutor");
    return found[0].props;
  };
  return { host, mic };
}

test("beside a pack, the mic holds its prefetch, and lets go after NAV_HOLD_MAX_MS", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { host, mic } = panel("/pack/abc");
  host.render(props);
  assert.ok("prefetch" in mic(), "the mic's Link has no prefetch prop: Next prefetches it on first paint");
  assert.equal(mic().prefetch, false, "the mic prefetched /voice-tutor inside the pack's load");
  t.mock.timers.tick(NAV_HOLD_MAX_MS - 1);
  host.flush();
  assert.equal(mic().prefetch, false, "let go before the max wait");
  t.mock.timers.tick(1);
  host.flush();
  assert.equal(mic().prefetch, undefined, "still held after NAV_HOLD_MAX_MS: the mic never prefetches");
  host.unmount();
});

test("on a screen with no pack to wait for, the mic prefetches as Next does by default", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const pathname of ["/dashboard", "/upload", "/library"]) {
    const { host, mic } = panel(pathname);
    host.render(props);
    assert.equal(mic().prefetch, undefined, `the mic was held on ${pathname}`);
    host.unmount();
  }
});
