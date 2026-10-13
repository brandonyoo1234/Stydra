/**
 * A demo press that failed for a moment can be pressed again from where the
 * failure is read.
 *
 * /try answers a failed build by scrolling its alert to the top of the phone.
 * For the failures that pass — a model that would not answer, an outage, a
 * connection that dropped — the alert says "Try again in a moment", and until
 * w37 it carried one control: "Create a free account". The button that would
 * try again was above the screen (its rect ran from -65 to -325 px at 390x844
 * and 320x568 on a local production build), and /api/try had already released
 * the demo, so the press the sentence asked for would have worked and nothing
 * in reach made it.
 *
 * These hold the three things the fix is: which failures get the button
 * (lib/demo-retry.ts, checked against the codes app/api/try/route.ts really
 * sends), that the page asks that question with what the route answered, and
 * what the alert then draws — rendered from the page's own JSX, compiled with
 * the real TypeScript transpiler, rather than matched as text.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { demoRetryOffered } from "../lib/demo-retry";
import en from "../lib/i18n/dictionaries/en";

const PAGE = withoutComments(src("app/try/page.tsx"));
const ROUTE = withoutComments(src("app/api/try/route.ts"));

/** Every `code` the demo route answers with, and the status it sends beside it. */
function routeCodes(): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of ROUTE.matchAll(/code:\s*"([a-z_]+)"[\s\S]{0,80}?\{\s*status:\s*(\d{3})\s*\}/g)) out.set(m[1], Number(m[2]));
  return out;
}

test("a failure that passes gets the press back; a cap and a verdict on the notes do not", () => {
  for (const code of ["ai_unavailable", "demo_unavailable", "server_error", "some_code_added_later"]) {
    assert.equal(demoRetryOffered(true, code), true, `${code} is a moment, and is not offered again`);
  }
  // A response that never came, a deadline, a stream that carried no card.
  assert.equal(demoRetryOffered(true, null), true, "a failure with no code is not offered again");
  for (const code of ["demo_ip_used", "demo_day_global"]) {
    assert.equal(demoRetryOffered(true, code), false, `${code} is a cap, and a second press is refused the same way`);
  }
  for (const code of ["demo_too_short", "demo_empty", "bad_request", "payload_too_large", null]) {
    assert.equal(demoRetryOffered(false, code), false, `a verdict on the notes (${code}) offers the same notes again`);
  }
});

test("held to the codes the route really sends: every 5xx is retried, no 429 is", () => {
  const codes = routeCodes();
  assert.ok(codes.size >= 6, `read only ${codes.size} codes out of app/api/try/route.ts`);
  const transient = [...codes].filter(([, status]) => status >= 500).map(([c]) => c);
  const caps = [...codes].filter(([, status]) => status === 429).map(([c]) => c);
  for (const c of ["ai_unavailable", "demo_unavailable", "server_error"]) assert.ok(transient.includes(c), `${c} is no longer a 5xx of the route`);
  for (const c of ["demo_day_global", "demo_ip_used"]) assert.ok(caps.includes(c), `${c} is no longer a 429 of the route`);
  for (const c of transient) assert.equal(demoRetryOffered(true, c), true, c);
  for (const c of caps) assert.equal(demoRetryOffered(true, c), false, `${c}: a 429 the alert offers to press again`);
});

test("the page asks with what the route answered, at the one place a build fails", () => {
  const run = PAGE.slice(PAGE.indexOf("async function runGenerate()"));
  const body = block(run, run.indexOf("{"));
  assert.match(body, /let refusal: string \| null = null;/);
  assert.match(body, /ours = failure\.status !== 400 && !oversized;\s*refusal = failure\.code \?\? null;/);
  const caught = body.slice(body.lastIndexOf("} catch (err) {"));
  assert.match(
    caught,
    /setOfferAccount\(ours\);\s*setOfferRetry\(demoRetryOffered\(ours, refusal\)\);/,
    "the catch does not decide the retry from this press's own failure",
  );
  // One place raises it and no more. Everything else puts it down: the photo
  // read — whose failure is not one a build can retry, and must not inherit a
  // build's answer — and every place that takes the account offer down, so a
  // retry never outlives the alert it was drawn in (tests/notice-outlives).
  assert.equal(PAGE.split("setOfferRetry(").length - 1 - (PAGE.split("setOfferRetry(false)").length - 1), 1, "something else raises the retry offer");
  assert.equal(
    PAGE.split("setOfferAccount(false);").length - 1,
    [...PAGE.matchAll(/setOfferAccount\(false\);\s*setOfferRetry\(false\);/g)].length,
    "the account offer is taken down somewhere the retry is left up",
  );
  const photo = PAGE.slice(PAGE.indexOf("async function runPhoto("));
  assert.match(block(photo, photo.indexOf("{", photo.indexOf(")"))), /setOfferAccount\(ours\);\s*setOfferRetry\(false\);/);
});

/* ── What the alert draws ─────────────────────────────────────────────────── */

type Props = Record<string, unknown> & { children?: ReactNode };
const Link = (p: Props) => createElement("a", { href: p.href as string, className: p.className as string }, p.children);

/** The alert's offer, as the page wrote it, for one set of the values it closes over. */
function offer(state: { offerAccount: boolean; offerRetry: boolean; hasPack?: boolean; streaming?: boolean; accountId?: string | null }) {
  const at = PAGE.indexOf("{offerAccount && !hasPack && (");
  assert.ok(at > 0, "the alert's offer is gone");
  assert.equal(PAGE.indexOf("{offerAccount && !hasPack && (", at + 1), -1, "the offer is drawn twice");
  const expr = block(PAGE, at).slice(1, -1);
  const names = ["React", "Link", "t", "generate", "offerAccount", "offerRetry", "hasPack", "streaming", "reading", "accountId", "carry", "topicOpen", "draftStashed", "DRAFT_SIGNUP", "signupPath", "aiDown", "sampleOverNotes"];
  const js = ts.transpileModule(`exports.make = (${names.join(", ")}) => (${expr});`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", js)(exported);
  let runs = 0;
  const t = (key: string) => key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], en) as string;
  const tree = (exported.make as (...v: unknown[]) => ReactNode)(
    { createElement },
    Link,
    t,
    () => { runs++; return Promise.resolve(); },
    state.offerAccount,
    state.offerRetry,
    state.hasPack ?? false,
    state.streaming ?? false,
    false,
    state.accountId ?? null,
    (href: string) => href,
    false,
    true,
    "/auth?mode=signup&draft=1",
    () => "/auth?mode=signup",
    // Not an outage the health route has confirmed: that row, with its third
    // button, is tests/try-outage-sample.test.ts.
    false,
    () => {},
  );
  const found: ReactElement<Props>[] = [];
  const walk = (n: ReactNode) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!isValidElement<Props>(n)) return;
    if (n.type === "button" || n.type === Link) found.push(n);
    walk(n.props.children);
  };
  walk(tree);
  return { html: tree ? renderToStaticMarkup(tree as ReactElement) : "", controls: found, runs: () => runs };
}

test("a transient failure: Try again first, filled and 44 px, and the account kept as the second button", () => {
  const o = offer({ offerAccount: true, offerRetry: true });
  assert.equal(o.controls.length, 2);
  const [retry, account] = o.controls;
  assert.equal(retry.type, "button");
  assert.equal(retry.props.type, "button", "a submit inside the alert would be a second form");
  assert.equal(retry.props.children, en.common.retry, "the label is not the existing common.retry");
  assert.match(String(retry.props.className), /\bbtn-glow\b/);
  assert.match(String(retry.props.className), /\bmin-h-11\b/, "the retry is not held to 44 px");
  assert.equal(retry.props.disabled, false);
  assert.equal(account.type, Link);
  assert.equal(account.props.children, en.growth.try.createAccount);
  assert.match(String(account.props.className), /\bbtn-ghost\b/, "two filled buttons side by side");
  assert.match(String(account.props.className), /\bmin-h-11\b/);
  assert.ok(o.html.indexOf(en.common.retry) < o.html.indexOf(en.growth.try.createAccount));
});

test("the retry is the build button's own press: the single-flight generate, once", () => {
  const o = offer({ offerAccount: true, offerRetry: true });
  (o.controls[0].props.onClick as () => void)();
  assert.equal(o.runs(), 1);
  assert.match(PAGE, /const generate = useSingleFlight\(runGenerate\);/);
  assert.equal(offer({ offerAccount: true, offerRetry: true, streaming: true }).controls[0].props.disabled, true);
});

test("a cap keeps the alert it had: the account, filled, and nothing to press again", () => {
  const o = offer({ offerAccount: true, offerRetry: false });
  assert.equal(o.controls.length, 1);
  assert.equal(o.controls[0].type, Link);
  assert.match(String(o.controls[0].props.className), /\bbtn-glow\b/);
  assert.match(String(o.controls[0].props.className), /\bmin-h-11\b/);
  assert.ok(!o.html.includes(en.common.retry));
});

test("no retry without the offer it sits in: a verdict on the notes, or a pack that survived", () => {
  // `offerAccount` is what every edit, new run and door clears; the retry is
  // read only inside it, so a stale `offerRetry` draws nothing.
  assert.equal(offer({ offerAccount: false, offerRetry: true }).html, "");
  assert.equal(offer({ offerAccount: true, offerRetry: true, hasPack: true }).html, "");
});
