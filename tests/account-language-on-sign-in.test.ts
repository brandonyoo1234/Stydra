/**
 * A password sign-in brings the account's language with it.
 *
 * The provider learns the account's language once, in its mount effect, and
 * skips that read for a visitor with no session in storage — which is every
 * signed-out visitor to /auth, and rightly: they must never download the auth
 * SDK to be told they have no account. But /auth signs in with a password and
 * then moves on with `router.push`, a client-side navigation inside the same
 * document, so the provider never mounts again. A Sinhala account on an
 * English phone signed in and read /dashboard and /upload in English, and the
 * packs it generated were asked for in English, until something reloaded the
 * page.
 *
 * So the read the mount skipped is owed once, on the first navigation that
 * finds a session in storage. Not to a visitor who said otherwise on this page:
 * a language picked on /auth, or named by a `?lang=` link, still wins, as it
 * does at mount.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";

import {
  authReads, backend, local, mountProvider, openAt, profileReads, profileWrites,
  resetBackend, settle, signIn, supabaseLoaded, until,
} from "./language-live";

after(() => { setTimeout(() => process.exit(process.exitCode ?? 0), 50).unref(); });

const SINHALA_ROW = () => ({ status: 200, body: [{ language: "si", plan: "free" }] });

test("a signed-out visitor moving between pages never loads the auth SDK", async () => {
  // First in the file: it is about what this process has loaded.
  resetBackend();
  local.clear();
  backend.profiles = SINHALA_ROW;
  const page = await mountProvider(openAt("/"));
  await until("ready", () => page.i18n().ready);
  page.go("/auth");
  await settle();
  page.go("/pricing");
  await settle();
  assert.equal(supabaseLoaded(), false, "a signed-out navigation loaded lib/supabase");
  assert.deepEqual(backend.seen, []);
  page.leave();
});

test("signing in on /auth turns the next page to the account's language, once", async () => {
  resetBackend();
  local.clear();
  backend.profiles = SINHALA_ROW;
  const page = await mountProvider(openAt("/auth"));
  await until("ready", () => page.i18n().ready);
  await settle();
  assert.equal(page.i18n().locale, "en");
  assert.deepEqual(backend.seen, [], "a signed-out /auth asked Supabase something");

  // What signInWithPassword leaves behind, then /auth's router.push.
  signIn();
  page.go("/dashboard");
  await until("the account's language arrived", () => page.i18n().locale === "si", 4000);
  assert.equal(page.i18n().wanted, "si", "what a pack is generated in is still the phone's language");
  assert.equal(local.getItem("stydra-lang"), "si");

  // One at a time: two renders in the same tick are batched into one.
  page.go("/upload");
  await settle();
  page.go("/review");
  await settle();
  assert.equal(profileReads().length, 1, "the owed read ran more than once");
  assert.equal(authReads().length, 1);
  assert.deepEqual(profileWrites(), []);
  page.leave();
});

test("a language picked on /auth before signing in still wins", async () => {
  resetBackend();
  local.clear();
  backend.profiles = SINHALA_ROW;
  const page = await mountProvider(openAt("/auth"));
  await until("ready", () => page.i18n().ready);
  page.i18n().setLocale("es" as never);
  await until("Spanish", () => page.i18n().locale === "es");
  signIn();
  page.go("/dashboard");
  await settle(500);
  assert.equal(page.i18n().locale, "es");
  assert.equal(profileReads().length, 0, "a pick was overruled by the row");
  page.leave();
});

test("a ?lang= link the visitor arrived on still wins", async () => {
  resetBackend();
  local.clear();
  backend.profiles = SINHALA_ROW;
  const page = await mountProvider(openAt("/auth?lang=fr"));
  await until("French", () => page.i18n().locale === "fr");
  signIn();
  page.go("/dashboard");
  await settle(500);
  assert.equal(page.i18n().locale, "fr");
  assert.equal(profileReads().length, 0);
  page.leave();
});

test("an account signed in at load is read once, by the mount, and not again on navigation", async () => {
  resetBackend();
  local.clear();
  backend.profiles = SINHALA_ROW;
  signIn();
  const page = await mountProvider(openAt("/dashboard"));
  await until("Sinhala", () => page.i18n().locale === "si");
  page.go("/upload");
  await settle();
  page.go("/review");
  await settle();
  assert.equal(profileReads().length, 1);
  page.leave();
});
