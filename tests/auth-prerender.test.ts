/**
 * /auth's static HTML holds the account form.
 *
 * It used to hold "Loading…" and nothing else: the form called
 * `useSearchParams`, which a static prerender cannot answer, so the prerender
 * stopped at the Suspense boundary around the whole form and shipped its
 * fallback. On Slow 4G the email field arrived with the JavaScript, about ten
 * seconds after the tap an advert had paid for.
 *
 * Which render, and why this one. This is a pure `renderToString` of the page
 * component, run inside Next's own work stores with a legacy-prerender unit
 * store — which is what makes `useSearchParams` throw the same
 * BailoutToCSRError it throws under `next build`, and so marks the boundary it
 * sits under as client-rendered (`<!--$!-->`) exactly as the built HTML does.
 * Not a curl of a build: `npm test` has neither a build nor Supabase's
 * environment, and this file runs with that environment removed on purpose,
 * so a page that pulled the client back into its module graph fails here too.
 * The curl of a real `next start` is the measurement, not the test.
 *
 * What it pins: the form, both fields and the submit button are rendered
 * outside every client-rendered boundary; the form is wrapped in the element
 * the pre-paint stylesheet hides and shows; and the stylesheet and script that
 * do that are in the HTML ahead of it. The dictionary is not loaded here, so
 * `t()` answers with its keys.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createElement, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { FORM_ID, PREPAINT_CSS, prepaintScript } from "../lib/auth-prepaint";
import { HINT_PREPAINT_ATTR, HINT_PREPAINT_CSS, hintPrepaintScript } from "../lib/webview-prepaint";

async function prerenderAuth(): Promise<string> {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  // Read once, when the page module is evaluated — set before the import.
  process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED = "true";
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const AuthPage = (await import("../app/auth/page")).default as ComponentType;
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  return workAsyncStorage.run({ route: "/auth", forceStatic: false } as never, () =>
    workUnitAsyncStorage.run({ type: "prerender-legacy" } as never, () =>
      renderToString(createElement(AppRouterContext.Provider, { value: router as never }, createElement(AuthPage))),
    ),
  );
}

const html = prerenderAuth();

/** The [start, end) ranges of every client-rendered Suspense boundary. */
function clientRendered(markup: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const open: Array<{ at: number; client: boolean }> = [];
  for (const m of markup.matchAll(/<!--(\$[!?]?|\/\$)-->/g)) {
    if (m[1] === "/$") {
      const start = open.pop();
      assert.ok(start, "a Suspense end marker with no start");
      if (start.client) ranges.push([start.at, m.index + m[0].length]);
    } else {
      open.push({ at: m.index, client: m[1] === "$!" });
    }
  }
  assert.equal(open.length, 0, "a Suspense boundary was never closed");
  return ranges;
}

function outsideClientRendering(markup: string, needle: string): void {
  const at = markup.indexOf(needle);
  assert.notEqual(at, -1, `${needle} is not in the prerendered HTML`);
  for (const [start, end] of clientRendered(markup)) {
    assert.ok(at < start || at >= end, `${needle} is inside a client-rendered boundary, so a browser gets it with the JavaScript`);
  }
}

test("the prerender still bails out on the query string, and only around the reader of it", async () => {
  const markup = await html;
  // If this stops being true the test below is proving nothing: the bailout
  // is what used to swallow the form.
  const ranges = clientRendered(markup);
  assert.equal(ranges.length, 1, "expected exactly one client-rendered boundary, AuthQuery's");
  const [start, end] = ranges[0];
  // The message in development builds of React, the digest in production.
  assert.match(markup.slice(start, end), /useSearchParams\(\)|BAILOUT_TO_CLIENT_SIDE_RENDERING/);
  assert.doesNotMatch(markup.slice(start, end), /<input|<form|<h1/, "the query reader's boundary took page content with it");
});

test("the account form, both fields and the submit button are in the static HTML", async () => {
  const markup = await html;
  for (const needle of [`id="${FORM_ID}"`, 'id="email"', 'type="email"', 'id="password"', 'type="password"', 'type="submit"']) {
    outsideClientRendering(markup, needle);
  }
  // The sign-up form, as the page is prerendered for ?mode=signup.
  assert.match(markup, /<h1[^>]*>auth\.createAccount<\/h1>/);
  assert.match(markup, /<button type="submit"[^>]*>auth\.signup<\/button>/);
  assert.match(markup, /id="password"[^>]*autoComplete="new-password"/);
});

test("a native submission could not put what was typed in an address", async () => {
  const markup = await html;
  const form = /<form [^>]*>/.exec(markup)?.[0] ?? "";
  assert.match(form, /method="post"/, "a GET submission writes the fields into the URL");
  // Nameless inputs are never part of a form's data set.
  const inputs = markup.match(/<input [^>]*>/g) ?? [];
  assert.equal(inputs.length, 2);
  for (const input of inputs) assert.doesNotMatch(input, /\sname=/, `${input} would be submitted`);
});

test("the form is drawn inside the element the pre-paint stylesheet shows", async () => {
  const markup = await html;
  const wrapper = markup.indexOf('<div data-auth-prepaint="form">');
  assert.notEqual(wrapper, -1, "the unasked form is not wrapped in the hidden-by-default element");
  assert.ok(markup.indexOf("<h1") > wrapper, "the heading is outside the wrapper");
  assert.ok(markup.indexOf('id="email"') > wrapper, "the email field is outside the wrapper");
  // The line everybody else reads until React has run: token holders, login
  // visits, returning sign-ins, unreadable storage.
  assert.match(markup, /<div data-auth-prepaint="wait"><p [^>]*role="status"[^>]*>common\.loading<\/p><\/div>/);
});

test("the stylesheet and the script are in the HTML, ahead of the form", async () => {
  const markup = await html;
  const style = markup.indexOf(`<style>${PREPAINT_CSS}</style>`);
  const script = markup.indexOf(`<script>${prepaintScript()}</script>`);
  assert.notEqual(style, -1, "the pre-paint stylesheet is missing or changed on its way into the HTML");
  assert.notEqual(script, -1, "the pre-paint script is missing or changed on its way into the HTML");
  const form = markup.indexOf("<form");
  assert.ok(style < form && script < form, "the form would be parsed before whatever decides whether to show it");
  outsideClientRendering(markup, "<style>");
  outsideClientRendering(markup, "<script>");
});

test("the Google button is the form's previous sibling, which the webview rule relies on", async () => {
  const markup = await html;
  // `[data-auth-google]+form` gives the form the margin it will have once
  // the button is gone; a wrapper between them makes that rule match nothing.
  assert.match(markup, /<div data-auth-google=""><button type="button"[\s\S]*?<\/div><\/div><\/div><form id="auth-form"/);
});

test("the open-in-your-browser line is in the HTML, marked, hidden by its own rule, after the script that clears it", async () => {
  const markup = await html;
  // lib/webview-prepaint.ts: drawn by the HTML so Instagram's browser shows it
  // with the form, instead of hydration drawing it as the last, largest paint.
  // data-fp-label: the first-paint script names the region in the reader's
  // language (lib/i18n/first-paint.ts, tests/auth-first-paint.test.ts).
  const strip = /<div role="region" aria-label="growth\.webview\.heading" class="[^"]*" data-webview-prepaint="" data-fp-label="growth\.webview\.heading">/.exec(markup);
  assert.ok(strip, "the line is not in the static HTML, or is not marked as the HTML's copy");
  const at = strip.index;
  outsideClientRendering(markup, strip[0]);
  assert.ok(at > markup.indexOf('<div data-auth-prepaint="form">'), "the line is outside the form's wrapper, so a token holder would see it");
  assert.ok(markup.startsWith(`<style>${HINT_PREPAINT_CSS}</style>`, at + strip[0].length), "the rule that hides it is not its first child");
  assert.match(markup.slice(at, at + 2000), /growth\.webview\.short/, "the HTML's copy is not the line's sentence");
  const script = markup.indexOf(`<script>${hintPrepaintScript()}</script>`);
  assert.notEqual(script, -1, "the script that clears the line is missing or changed on its way into the HTML");
  assert.ok(script < at, "the line would be parsed before the script that decides whether it shows");
  const count = (s: string) => s.split(HINT_PREPAINT_ATTR).length - 1;
  assert.equal(count(markup), 1 + count(HINT_PREPAINT_CSS), "the mark is on something besides the strip and its rule");
});
