/**
 * /upgrade's nav is as tall on a phone in the server's HTML as it is once the
 * page knows who is reading, so nothing under it moves when the controls land.
 *
 * The bar's only server-drawn child is the brand link around a 36 px mark.
 * Everything beside it (My packs, or Sign in and Sign up) is drawn after
 * hydration, and app/globals.css gives every `.btn-ghost` 44 px under a coarse
 * pointer. Measured on main against the local production build with touch
 * emulated (360x740): the bar went from 36 to 44 px when they arrived and
 * <main> moved 8 px down, on every phone visit. The brand link now holds the
 * 44 px from the start, and only for a coarse pointer: a mouse's controls are
 * shorter than the 36 px mark, so its bar never grew and keeps its height.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

import UpgradePage from "../app/upgrade/page";

test("the brand link holds the 44 px a phone's nav controls arrive at, and only on a phone", () => {
  const nav = /<nav[\s\S]*?<\/nav>/.exec(renderToString(createElement(UpgradePage)))?.[0] ?? "";
  const brand = /<a\s[^>]*href="\/"[^>]*>/.exec(nav)?.[0];
  assert.ok(brand, "no brand link in the server's nav");
  const classes = (/\sclass="([^"]*)"/.exec(brand)?.[1] ?? "").split(/\s+/);
  assert.ok(classes.includes("pointer-coarse:min-h-11"),
    "the bar is 36 px tall until the 44 px controls arrive, and the page under it moves");
  assert.ok(!classes.some((c) => /^min-h-/.test(c)), "the bar grew for a mouse too");
});
