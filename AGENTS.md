<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Checks

Run all four before calling a change done:

```
npx tsc --noEmit          # 0 errors
npm run build             # ✓ Compiled, 48/48 static pages
npx eslint app components lib
npm test
```

ESLint has a known baseline of 10 errors, all `react-hooks/set-state-in-effect`
on mount-time localStorage reads. Don't chase them; do check the count hasn't
grown.

`npm test` is node's own runner via `tsx` — no framework, no config. The suite
covers the contracts that are invisible in a type check: locale parity across
the 9 dictionaries and that every `t()` key resolves, the error-code → i18n-key
contract between routes and clients, `readApi`/`apiErrorMessage` precedence,
that no AI provider error text about our account can reach a student, the plan
gates and quotas against a stub PostgREST, request size caps, and the Office
extractor's decompression bound.

# Translations

`lib/i18n/dictionaries/en.ts` is the source of truth — `Dictionary = typeof en`,
so the other 8 locales fail to typecheck the moment they drift. Adding a key
means adding it to all nine. `npm test` checks placeholders match too.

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
