# english-link — "English" in the landing page's language row does nothing for a visitor whose stored language is not English

## Problem (verified in source)
components/LocaleLinks.tsx:56-60 gives every language an href of localeHomePath(l); for English that is "/". A visitor who arrived on /ko (or whose browser picked ko, or who has ko stored) and presses "English" lands on "/", where the stored/negotiated locale is applied again: the page stays Korean. tests/home-locale-links.test.ts:106-112 pins the href and nothing about the choice. The other nine links work because their paths carry the locale.

## Who / cost
Signed-out visitors, the top of the funnel: 33 a week, a real share from ko/si audiences on shared or school devices. A language link that does nothing reads as a broken site on the first page.

## Fix
Read how the locale is chosen and stored first (lib/i18n/config.ts, the LanguageProvider, and how ?lang= is honoured: w36 "signup lang = language asked for", w34 "?lang= on email links"). Then make the English entry choose English, the smallest way that keeps crawlers' hrefs stable:
- preferred: keep href "/" and add an onClick that calls the provider's setLocale("en") (persisting exactly as the in-app switcher does) before navigation; LocaleLinks may need a tiny client child for that one link. The server-rendered HTML and hreflang set stay as they are.
- or, if a click handler cannot land before navigation: href "/?lang=en" only when the current locale is not en, provided "/" already honours and stores ?lang=en and the canonical stays "/".
Pressing another language then English must give English on "/" and on the next page (/auth, /try). No change for a visitor already in English. Do not change the nine other links, the sitemap or metadata.

## Owned files
components/LocaleLinks.tsx (+ a small client child beside it if needed), tests/home-locale-links.test.ts. Read-only: lib/i18n/*, app/page.tsx.

## Before / after (harness: next start, signed out, installed Chrome, fresh profile)
Open /ko, press "English": before, "/" renders Korean (read the h1); after, English, and /try opened next is English; reload "/" stays English. Open "/" with Accept-Language ko and no stored choice, press English: English. From English press 한국어 then English: English. View-source of "/" still has the same ten hrefs and hreflang links as main (diff them); CLS 0; no extra request.

## Tests that must fail on main
home-locale-links: the English entry carries the choice (a handler that sets "en", or the lang param when current is not en) and the other nine hrefs are unchanged. Mutant: remove the handler -> red.
Run tests/home-*.test.ts, tests/i18n.test.ts, tests/seo*.test.ts if present.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
