/**
 * Reading the app's own source as text, for the guards that check a shape
 * rather than a value.
 *
 * There is no DOM in this suite, so a rule like "every screen's loader has
 * somewhere for a crash to go" can only be checked by reading the wiring. Two
 * files now do that, and both needed the same four things: the list of source
 * files, and a brace/paren walker that doesn't get lost inside a string. The
 * walker is the part worth having in one place — a copy that skips strings and
 * a copy that doesn't disagree about where a function ends, and the one that's
 * wrong stops finding the thing it was written to find without failing.
 *
 * Comments are not stripped here. A caller decides that, because
 * `withoutComments` costs a pass over every file and not every scan needs it —
 * `tablesNamed` is the exception, and strips them itself, because a table name
 * in a comment is never a use of that table.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";

import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

/** One file, by repo-relative path. */
export const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

/**
 * Every file the app is built from, so a new screen can't opt out of a rule
 * by being new.
 */
export function sources(): [string, string][] {
  const out: [string, string][] = [];
  for (const dir of ["app", "components", "lib"]) {
    for (const rel of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      if (rel.endsWith(".ts") || rel.endsWith(".tsx")) out.push([`${dir}/${rel}`, src(`${dir}/${rel}`)]);
    }
  }
  return out;
}

/**
 * Every route with a page on disk, as the pathname a browser would ask for.
 *
 * Dynamic segments stay as written — `/pack/[id]`, `/share/[share_id]` — so a
 * caller decides whether a concrete path matching one of them counts. Route
 * groups and `_private` folders don't appear in a URL, and `app/api` holds
 * handlers rather than pages.
 *
 * Lived in tests/public-entry-pages.test.ts, which was the only file that
 * needed it until a second one did. A copy would be two walkers that have to
 * agree about what a route is, and the one that is wrong stops finding the
 * thing it was written to find without failing.
 */
export function routesOnDisk(): string[] {
  const out: string[] = [];
  const walk = (dir: string, urlPath: string) => {
    if (existsSync(join(dir, "page.tsx"))) out.push(urlPath || "/");
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name === "api" || entry.name.startsWith("_")) continue;
      if (entry.name.startsWith("(")) { walk(join(dir, entry.name), urlPath); continue; }
      walk(join(dir, entry.name), `${urlPath}/${entry.name}`);
    }
  };
  walk(join(ROOT, "app"), "");
  return out.sort();
}

/**
 * Every API route file, as [repo-relative path, source].
 *
 * Recursive, which is the whole reason it is here. A flat read of `app/api`
 * sees `generate/route.ts` and misses `pack/[id]`, `cron/reminders`,
 * `webhooks/lemonsqueezy`, `invite/[token]`, `share/[share_id]` and
 * `reminders/unsubscribe` — a quarter of the routes, including the two that
 * take money and the one that runs unattended. A rule about routes that skips
 * those is a rule that stopped applying the first time someone nested one, and
 * says nothing while it happens.
 */
export function apiRoutes(): [string, string][] {
  const base = join(ROOT, "app", "api");
  return (readdirSync(base, { recursive: true }) as string[])
    .filter((rel) => rel.endsWith("route.ts"))
    .map((rel) => rel.split(sep).join("/"))
    .sort()
    .map((rel) => [`app/api/${rel}`, src(`app/api/${rel}`)]);
}

/**
 * Every database table the app names, as `table → the files that name it`.
 *
 * `.from("x")` is how every read and write in this app starts, so this is the
 * app's own answer to "which tables are there?" — the answer two guards need to
 * check a hand-written list against: tests/owned-writes (whose rows belong to a
 * student) and tests/account-delete (which tables a deletion has to reach). A
 * list checked against nothing drifts in both directions at once, and both
 * directions have already happened here.
 *
 * `admin.storage.from("avatars")` is a bucket, not a table, and it is the one
 * `.from` in the tree that isn't PostgREST. It is excluded by looking back for
 * `storage` rather than by naming `avatars`, so a second bucket doesn't quietly
 * enter the app as a table nobody deletes.
 *
 * Comments come out first: this file's own docblocks name tables in prose, and
 * a scan that counts those is a scan that says a dropped table is still in use.
 */
export function tablesNamed(files: [string, string][] = sources()): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [rel, raw] of files) {
    const code = withoutComments(raw);
    for (const m of code.matchAll(/\.from\(\s*"([a-z_]+)"\s*\)/g)) {
      // `.storage.from(` — and the `const bucket = admin.storage; bucket.from(`
      // shape too, which nothing writes today but which this would still catch.
      if (/storage[\s.]*$/.test(code.slice(Math.max(0, m.index - 40), m.index))) continue;
      const seen = out.get(m[1]) ?? [];
      if (!seen.includes(rel)) seen.push(rel);
      out.set(m[1], seen);
    }
  }
  return out;
}

/** The index just past the closing quote of the literal opening at `start`. */
export function skipString(source: string, start: number): number {
  const quote = source[start];
  for (let i = start + 1; i < source.length; i++) {
    if (source[i] === "\\") { i++; continue; }
    if (source[i] === quote) return i;
  }
  return source.length;
}

/** The index just past the `}` closing the `{` at `open`, quotes stepped over. */
export function blockEnd(source: string, open: number): number {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i + 1;
  }
  return source.length;
}

/** The `{…}` block that opens at `open`, braces balanced. */
export function block(source: string, open: number): string {
  return source.slice(open, blockEnd(source, open));
}

/**
 * The index just past the `>` closing the JSX tag opening at `start`.
 *
 * Not `/<input[^>]*>/`. That regex stops at the `>` in `onChange={(e) => …}`,
 * so it hands back a third of the tag and every attribute after the first
 * handler reads as absent — which is a scan that passes by not looking.
 */
export function tagEnd(source: string, start: number): number {
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return i + 1;
  }
  return source.length;
}

/** The opening tag that starts at `start`, `>` inside braces stepped over. */
export const tag = (source: string, start: number) => source.slice(start, tagEnd(source, start));

/** The index just past the `)` closing the `(` at `open`, quotes stepped over. */
export function closeParen(source: string, open: number): number {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i + 1;
  }
  return source.length;
}
