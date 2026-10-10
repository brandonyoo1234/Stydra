/**
 * The crash screen is as dark as the app it stands in for.
 *
 * app/layout.tsx tells the browser the app is dark twice — the viewport export
 * that becomes <meta name="color-scheme" content="dark">, and `color-scheme:
 * dark` on :root in globals.css. app/global-error.tsx has neither: it replaces
 * the root layout when it renders, so the viewport export is gone with it, and
 * it cannot count on globals.css having loaded (that failing is one of the
 * reasons it is on screen). Its own <html> said nothing, so the browser drew
 * the scrollbar, the focus ring and the button's default chrome for a light
 * page, on #0A1510.
 *
 * Rendered rather than read: what matters is the markup the browser gets.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import GlobalError from "../app/global-error";

const html = renderToStaticMarkup(
  createElement(GlobalError, { error: new Error("boom"), unstable_retry: () => {} })
);

test("the crash screen's own <html> says it is dark", () => {
  const open = /<html\b[^>]*>/.exec(html);
  assert.ok(open, "global-error no longer renders its own <html>");
  const style = /\bstyle="([^"]*)"/.exec(open[0]);
  assert.ok(style, `the crash screen's <html> carries no style: ${open[0]}`);
  assert.match(
    style[1],
    /(?:^|;)\s*color-scheme\s*:\s*dark\s*(?:;|$)/,
    "the crash screen's <html> does not declare color-scheme: dark"
  );
  assert.match(open[0], /\blang="en"/, "the lang attribute went missing beside it");
});

test("and its head carries the meta the browser reads before any style", () => {
  const head = /<head\b[^>]*>([\s\S]*?)<\/head>/.exec(html);
  assert.ok(head, "the crash screen has no <head>");
  const metas = [...head[1].matchAll(/<meta\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((m) => /name="color-scheme"/.test(m));
  assert.equal(metas.length, 1, `expected one color-scheme meta in the head, found ${metas.length}`);
  assert.match(
    metas[0],
    /content="dark"/,
    "the color-scheme meta offers something other than dark, and there is no light crash screen"
  );
  assert.ok(!/color-scheme[^<]*light/.test(html), "the crash screen offers the browser a light scheme");
});
