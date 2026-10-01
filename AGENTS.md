<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Checks

Run all four before calling a change done:

```
npx tsc --noEmit               # 0 errors
npm run build                  # ✓ Compiled, 87/87 static pages
npx eslint app components lib scripts tests
STYDRA_GATE=1 npm test         # ℹ fail 0, after the build
```

`STYDRA_GATE=1` (or any `CI`) is what makes the one test that reads the build,
/auth's first-chunk check, fail when `.next` is missing or older than the
source; without it that test skips and prints a `✖ not run:` line instead.

**ESLint's baseline is silence.** It exits 0 and prints nothing — no errors and
no warnings. So anything it prints is something this change introduced, warnings
included; there is no list of known ones to read past. (The `tests` and
`scripts` directories are in that sweep, and they are source like any other.)

`npm test` is node's own runner via `tsx` — no framework, no config. Its output
is not TAP: the totals are `ℹ pass` / `ℹ fail`, a failure is a line starting
`✖`, and the reporter prints each failure twice, so
`npm test 2>&1 | grep -E "^(✖|ℹ (pass|fail))" | sort -u` is the honest summary.
One file at a time is `npx tsx --test tests/<name>.test.ts`.

The suite covers the contracts that are invisible in a type check: locale parity
across the dictionaries and that every `t()` key resolves, the error-code →
i18n-key contract between routes and clients, `readApi`/`apiErrorMessage`
precedence, that no AI provider error text about our account can reach a
student, the plan gates and quotas against a stub PostgREST, request size caps,
and the Office extractor's decompression bound.

# Translations

`lib/i18n/dictionaries/en.ts` is the source of truth — `Dictionary = typeof en`,
so the other locales fail to typecheck the moment they drift. `LOCALES` in
`lib/i18n/config.ts` is the list, and adding a key means adding it to all ten.
`npm test` checks placeholders match too, and `tests/docs.test.ts` fails if this
sentence's count stops matching `LOCALES`.

# Server errors

Routes answer failures with `{ error, code, vars }`: `error` is an English
sentence for logs and non-UI callers, `code` is what the client translates on.
Adding a code means adding it to `CODE_KEYS` in `lib/api-response.ts` and to the
`SENT_VARS` table in `tests/i18n.test.ts`, which is what keeps the two in sync.

# Profiles

`profiles` has one row per user, enforced by the unique index in
`db/profiles-unique.sql`. Never write it with a bare `insert` or a bare
`update` — use `saveProfile` from `lib/profile.ts`. An `UPDATE` matching no rows
is not an error, and a check-then-insert races with the Lemon Squeezy webhook;
either one produces a duplicate row, and a duplicate row reads as `PGRST116` —
the same code as "no rows" — which the app reads as an unsubscribed account.
