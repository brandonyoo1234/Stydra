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
import { dirname, join, relative, resolve, sep } from "node:path";

import { needsSession } from "../lib/protected-routes";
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
 *
 * `route.tsx` too, for the same reason. A handler that draws an image with JSX
 * (app/api/og/result) is written as .tsx, and a walk that read only .ts would
 * leave it outside every guard here — including the one that asks each public
 * route why it is public.
 */
export function apiRoutes(): [string, string][] {
  const base = join(ROOT, "app", "api");
  return (readdirSync(base, { recursive: true }) as string[])
    .filter((rel) => /(^|[\\/])route\.tsx?$/.test(rel))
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
 * enter the app as a table nobody deletes. The lookback wants `.storage`
 * immediately before the `.from`, which is how every bucket call in the app is
 * written; a bucket reached through a variable — `const b = admin.storage`,
 * then `b.from("x")` — would read as a table, and be reported as one the
 * account-delete list has never heard of. Loud, and in the safe direction.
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

/**
 * Files Next renders at whatever route went wrong, so they are public wherever
 * a public route is (01-app/03-api-reference/03-file-conventions).
 */
const ANY_ROUTE = new Set(["not-found.tsx", "error.tsx", "global-error.tsx", "loading.tsx", "template.tsx"]);

function walkTsx(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) walkTsx(full, out);
    else if (e.name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

/**
 * Which .tsx modules can render for a reader with no account, as
 * `repo-relative path → source with comments stripped`.
 *
 * A grep for hrefs in `app/` alone would miss anything a page pulls in from
 * `components/`, and treating every component as public would flag the whole
 * signed-in shell. So the reachability is computed rather than assumed: route
 * entry points get labelled with the routes they answer, and the labels are
 * pushed down the import edges until nothing moves.
 *
 * Two deliberate imprecisions, both erring toward calling a module public,
 * which is the direction that costs an argument in a comment rather than a
 * missed exit:
 *  - the root layout's route is "/" though it renders everywhere;
 *  - a module reachable from both a public and a protected route counts as
 *    public, even where the link sits in a branch only the app reaches.
 *
 * It lived in tests/public-exits.test.ts until a second guard needed the same
 * question answered — tests/auth-return.test.ts, about which sign-in links
 * carry the reader's destination with them. Two walks that have to agree about
 * what "public" means is how one of them quietly stops finding anything.
 */
export function publicModules(): Map<string, string> {
  const files = new Map<string, string>();
  for (const d of ["app", "components", "lib"]) {
    for (const f of walkTsx(join(ROOT, d))) files.set(f, withoutComments(readFileSync(f, "utf8")));
  }

  const resolveSpec = (importer: string, spec: string): string | null => {
    const base = spec.startsWith("@/") ? join(ROOT, spec.slice(2))
      : spec.startsWith(".") ? resolve(dirname(importer), spec)
        : null;
    if (!base) return null;
    for (const cand of [`${base}.tsx`, join(base, "index.tsx")]) if (files.has(cand)) return cand;
    return null;
  };

  const routes = new Map<string, Set<string>>();
  for (const f of files.keys()) routes.set(f, new Set());
  for (const [f] of files) {
    if (!f.startsWith(join(ROOT, "app"))) continue;
    const rel = relative(join(ROOT, "app"), f);
    const parts = rel.split("/");
    const name = parts[parts.length - 1];
    // A route group — (marketing) — is a folder that isn't a URL segment.
    const route = "/" + parts.slice(0, -1).filter((p) => !p.startsWith("(")).join("/");
    if (ANY_ROUTE.has(name)) routes.get(f)!.add("*");
    else if (name === "page.tsx" || name === "layout.tsx") routes.get(f)!.add(route);
  }

  // Both static `from "…"` and the `import("…")` in a next/dynamic call, which
  // is how the signed-in home and the tutor are loaded.
  const edges = new Map<string, string[]>();
  for (const [f, s] of files) {
    const out = new Set<string>();
    for (const m of s.matchAll(/(?:from\s+"([^"]+)"|import\(\s*"([^"]+)"\s*\))/g)) {
      const r = resolveSpec(f, m[1] ?? m[2]);
      if (r) out.add(r);
    }
    edges.set(f, [...out]);
  }
  for (let moved = true; moved;) {
    moved = false;
    for (const [f, deps] of edges) {
      const mine = routes.get(f)!;
      if (mine.size === 0) continue;
      for (const d of deps) {
        const theirs = routes.get(d)!;
        for (const r of mine) if (!theirs.has(r)) { theirs.add(r); moved = true; }
      }
    }
  }

  const out = new Map<string, string>();
  for (const [f, s] of files) {
    const rs = routes.get(f)!;
    if ([...rs].some((r) => r === "*" || !needsSession(r))) out.set(relative(ROOT, f), s);
  }
  return out;
}

/**
 * The index **of** the closing quote of the literal opening at `start`.
 *
 * On the quote, not past it: every caller steps with `i = skipString(source, i)`
 * inside a `for (…; i++)`, and the loop's own increment is what moves off it.
 *
 * A template literal's `${…}` is code rather than text, and code can hold
 * quotes, braces, parens and whole nested template literals. Scanning for the
 * next backtick ends the literal *inside* the substitution — after which every
 * brace and paren is counted at the wrong nesting, and `blockEnd`, `block`,
 * `tagEnd` and `closeParen` all hand back a region that stops in the middle of
 * the thing they were asked for. There are 26 of these in the tree, 25 of them
 * in the prompt-building of app/api routes:
 *
 *     `/auth?redirect=${encodeURIComponent(`${pathname}${search}`)}`
 *
 * So a substitution is brace-matched through, with nested literals recursed
 * into. A guard that reads a truncated handler body doesn't fail — it passes,
 * having looked at less than it was asked to.
 */
export function skipString(source: string, start: number): number {
  const quote = source[start];
  for (let i = start + 1; i < source.length; i++) {
    const c = source[i];
    if (c === "\\") { i++; continue; }
    if (c === quote) return i;
    if (quote !== "`" || c !== "$" || source[i + 1] !== "{") continue;
    let depth = 1;
    i += 2;
    while (i < source.length && depth > 0) {
      const d = source[i];
      if (d === '"' || d === "'" || d === "`") i = skipString(source, i);
      else if (d === "{") depth++;
      else if (d === "}") depth--;
      i++;
    }
    i--; // back onto the `}`, so the loop's i++ lands just past it
  }
  return source.length;
}

/**
 * The index just **past** the literal opening at `start`.
 *
 * The same walk as `skipString`, for the callers that advance straight to what
 * it returns instead of stepping there with a loop's own `i++`. Both readings
 * were written out longhand in tests/api-error-codes and tests/server-number-vars
 * — two more copies, differing from this file's by one, which is the sort of
 * difference that reads as a typo until it silently shifts a scan by a
 * character. One walk, two names for where it stops.
 */
export function pastString(source: string, start: number): number {
  return Math.min(skipString(source, start) + 1, source.length);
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

/**
 * The index just past the `>` closing the type arguments opening at `open`.
 *
 * The same walk again, for the one bracket in this language that a regex cannot
 * stand in for even once. `<[^<>]*>` reads `fetchAllIn<Omit<Pack, "flashcards">
 * & { flashcards: unknown }, number>` as no type arguments at all, because a
 * character class cannot span the inner pair — and a scan that then looks for
 * the `(` finds a `<` instead and passes the call over. Both of /dashboard's
 * paged reads are written that way.
 *
 * Two differences from the others, and neither is optional. `>` is also the tail
 * of `=>`, and a type argument list can hold a function type —
 * `fetchAllRows<(row: Row) => Key>` — so an arrow counted as a close ends the
 * list a third of the way in. And angles, unlike braces and parens, are not
 * reliably balanced in source text: `a < b` is a comparison. So this is asked
 * only where a `<` follows a name, and answers `open + 1` when nothing closes
 * it — which says "that was one ordinary character", and leaves a caller
 * stepping forward one at a time exactly where it already was.
 */
export function typeArgsEnd(source: string, open: number): number {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if (c === "<") depth++;
    else if (c === ">" && source[i - 1] !== "=" && --depth === 0) return i + 1;
  }
  return open + 1;
}

/**
 * The `{` that opens a block a *statement* lives in rather than a value.
 *
 * A component body holds every condition in the component, so counting it as
 * something a line is shown "under" would let any screen satisfy any question
 * about what it checks first, by having the right word somewhere in the file.
 * What tells the two apart is the token before the brace: a `)` closes the head
 * of an `if`/`for`/`while`/`catch` or a parameter list, an `=>` opens an arrow's
 * body, and `try`/`else`/`do`/`finally` take a block with no head at all. Every
 * other `{` in this codebase opens something with a value — a JSX expression
 * container, an object, an interpolation — and those are the ones a line sits
 * inside of.
 */
const STATEMENT_BLOCK = /(?:\)|=>|\b(?:try|else|do|finally))\s*$/;

/**
 * The conditions deciding whether the code at `at` is drawn at all, innermost
 * first.
 *
 * Three of this suite's rules are the same question asked about different
 * words: is the "build your first pack" invitation under something that knows
 * the read failed, is a count under something that knows it was counted, is a
 * red line about the last attempt under something that knows a new one hasn't
 * started. Answering it means walking out from a position through the `{…}`
 * still open around it and reading the head of each — the text from its brace
 * up to whichever comes first, the position asked about or the next container
 * on the way in. Balanced `{…}` passed on the way are stepped over whole: a
 * style object that closed again is a finished value, not something wrapped
 * around anything.
 *
 * Only heads holding a `?`, `&&` or `||` come back, because those are the ones
 * that decide anything; a container that always renders its contents is not an
 * answer to "when is this shown".
 *
 * Hand this comment-free source. A commented-out branch is text like any other
 * to a brace walk, and one left above a fix is exactly the shape that would
 * answer for the code that replaced it.
 */
export function guardsAt(source: string, at: number): string[] {
  const opens: number[] = [];
  for (let i = 0; i < at; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if (c === "{") opens.push(i);
    else if (c === "}") opens.pop();
  }

  const out: string[] = [];
  for (let k = opens.length - 1; k >= 0; k--) {
    const open = opens[k];
    if (STATEMENT_BLOCK.test(source.slice(Math.max(0, open - 40), open))) continue;
    const stop = k + 1 < opens.length ? opens[k + 1] : at;
    let head = "";
    for (let i = open + 1; i < stop; i++) {
      const c = source[i];
      if (c === '"' || c === "'" || c === "`") {
        const end = pastString(source, i);
        head += source.slice(i, end);
        i = end - 1;
        continue;
      }
      if (c === "{") { i = blockEnd(source, i) - 1; continue; }
      head += c;
    }
    if (/\?|&&|\|\|/.test(head)) out.push(head);
  }
  return out;
}
