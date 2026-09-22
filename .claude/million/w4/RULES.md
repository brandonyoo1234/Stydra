# Wave 4 — rules every agent follows

You are one of four agents working the same repo in parallel. Read this once,
then read only your own item sections. Do not read the other agents' items.

## Your worktree

Work ONLY inside your own worktree. Create it from the main checkout:

```
git -C /Users/brandon/memora worktree add /Users/brandon/memora/.claude/worktrees/w4-X -b million/w4-X main
cp /Users/brandon/memora/.env.local /Users/brandon/memora/.claude/worktrees/w4-X/.env.local
ln -s /Users/brandon/memora/node_modules /Users/brandon/memora/.claude/worktrees/w4-X/node_modules
```

Both lines, not just the first. `.env.local` is untracked, so a fresh worktree
has none and `npm run build` fails outright — that one announces itself. The
symlink is the quiet one: `node_modules` is untracked too, and without it the
gate does not fail loudly, it fails *selectively*. `tsx` is what `npm test`
runs on, so with no `node_modules` there is no test run at all; install one
late and `tests/auth-errors.test.ts` reports failures that belong to the empty
directory rather than to your change, and you go looking for them in code that
is fine. Symlink rather than a second install: one tree, one resolution, and
nothing to drift. Substitute your own letter for `X`.

**Never `cd` into /Users/brandon/memora itself.** A compound `cd` silently moves
the session's working directory and you will start editing another agent's
files. Use `git -C <path>` for git commands against the main checkout.
**Never `git stash`.** **Never `git commit -a`** — it sweeps in whatever else is
in flight. Add files by explicit path.

## The gate — all four, before you call anything done

```
npx tsc --noEmit                                     # 0 errors
npx eslint app components lib scripts tests          # prints NOTHING. Silence is the baseline.
npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u   # fail 0
npm run build 2>&1 | tr '\r' '\n' | grep -E "Compiled successfully|\([0-9]+/[0-9]+\)|Failed|Error"
```

The build's `(N/N)` line is overwritten by carriage returns — the `tr` is why you
can read it. Expect 81/81 unless you added a page.

## House rules that bite

- `lib/i18n/dictionaries/en.ts` is the source of truth (`Dictionary = typeof en`).
  A new key means **all ten** locales — `en es fr pt de hi zh ja ko si` — with
  matching `{placeholders}`.
- `tests/dictionary-keys.test.ts` fails on any `en` leaf nothing names. You
  cannot add a key "for later".
- Never spell a numeral into a dictionary string. Send it as a `{var}`.
- French buttons take the infinitive ("Créer", not "Créez").
- No locale string may name a *trial*: デモ / 데모, never 体験版 / 체험판.
- New error codes go in `CODE_KEYS` (lib/api-response.ts) **and** `SENT_VARS`
  (tests/i18n.test.ts).
- `profiles` is written only through `saveProfile` (lib/profile.ts).
- `tests/lang-link.test.ts` decides a page "speaks the reader's language" by
  finding `useI18n` anywhere in its import tree. **Anything you add to
  `lib/launch-price.ts`, `lib/plan.ts` or `lib/checkout.ts` inherits this** —
  never pass a translator `t` as a parameter into a module the landing page
  imports. Pass the already-resolved string.
- Async effect guards must be named `alive`/`cancelled`/`canceled`/`ignore`/
  `stale` (tests/stale-effect.test.ts). A scroll container needs `tabIndex={0}`
  and a name (tests/wrapping.test.ts). A `<Link>` must carry `href`
  (tests/clickable-elements.test.ts).
- If a page joins `PUBLIC_PAGES` you must ALSO update: `PAGE_NOTES`
  (lib/llms-txt.ts), `OG_CARDS` (lib/og-copy.ts), `GENERATED_CARDS`
  (lib/public-pages.ts), and the `PUBLIC` set in
  `tests/public-entry-pages.test.ts`. Four places. Miss one and the suite tells
  you, but only after a full run.
- This is **not** the Next.js in your training data. Read
  `node_modules/next/dist/docs/` before using an API you are not certain of.

## Ship dark

No migrations. No new columns. No new required env vars. If your change wants a
column that does not exist, ship it INERT: read the column, and on the
missing-object error (`PGRST204`, `42703`, `PGRST205`, `42P01`, `23514`) fall
back to today's behaviour exactly once, silently, with no user-visible change.
Put the exact SQL in your `.progress` file under a heading `OWNER SQL` — do
**not** append to `.claude/million/owner-items.md`, the integrator folds it in.

## Finishing

1. Gate green.
2. Commit on your own branch, explicit paths. **Do not push. Do not merge.**
3. Write `/Users/brandon/memora/.claude/million/w4/<X>.progress` — in the MAIN
   checkout, not your worktree. One line per item: `ITEM: done|skipped|partial -
   what and why`. Say what you did NOT do and why, plainly. If you changed the
   dictionaries, say whether the `en` leaf count moved and to what.
4. Report back: items done, items skipped, gate numbers, any owner SQL.

Do not fix things outside your items. If you find something real, write it in
your `.progress` under `FOUND, NOT FIXED` and leave it.
