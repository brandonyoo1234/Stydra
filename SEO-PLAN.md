# Stydra organic search & answer-engine plan

Companion to [GROWTH-STRATEGY.md](GROWTH-STRATEGY.md), which ranks the channels.
This one is only about the channel that lives in this repo: pages a stranger
finds without being sent, and the answers assistants give when asked what to
use. It is written to be picked up cold — what shipped, the rules a new page has
to keep, what is left, and which of it only you can do.

## The claim this started from, checked

The brief was a case study: *Studley AI's SEO and LLM search optimisation took
MRR from $20,000 to over $150,000 as organic traffic passed 5,000 clicks a day,
per Trailblazer Marketing.*

Neither name resolves to anything verifiable, and the shape of the number — a
round 7.5x, attributed to an agency, with the agency named — is the shape of an
agency's own lead-generation content rather than of a measurement. **Treat the
figure as advertising.** The tactics underneath it are real and are what this
document is about; the timeline attached to them is not.

What is true, and worth being blunt about: 5,000 organic clicks a day is a
domain-authority outcome, not a markup outcome. Nothing in this file produces it
this quarter. What markup does is make every visit that *would* have found the
site actually land, in the right language, on a page that answers the question
asked — and make the assistants that increasingly stand between a student and a
search quote the right price. That is the part that is free, permanent, and
entirely inside this repo.

The prior reality check still binds: pouring traffic into a product that retains
12% loses people faster and teaches you nothing. This work is cheap and
compounds, so it is worth doing now — it is not a substitute for the retention
sequence in [GROWTH-STRATEGY.md](GROWTH-STRATEGY.md).

## What shipped

**Nine translated landing pages, at nine indexable URLs.** `/es`, `/fr`, `/pt`,
`/de`, `/hi`, `/zh`, `/ja`, `/ko`, `/si`. Before this the ten translations
existed only behind `?lang=`, resolved in the browser — so the served HTML for
every visitor on earth was English, and Google had one English page to rank in
ten markets. Each URL now server-renders the full translated pitch, states its
language in a `Content-Language` header (`next.config.ts`), carries its own
`<title>` and description in that language — the product named in that
language's search words, from `lib/i18n/seo-meta.ts`, not the hero slogan — and
emits `SoftwareApplication` + `FAQPage` structured data tagged `inLanguage`.
One component, `components/LocalizedLanding.tsx`, behind nine explicit route
files — not a `[locale]` dynamic segment, which would answer every unmatched
one-word path with a 200 and mint unlimited duplicate URLs.

**A reciprocal hreflang cluster across all ten.** `hreflangAlternates()` in
`lib/public-pages.ts`, named by each locale page *and by the English homepage*,
because an annotation Google cannot see returned is an annotation it discards.
Bare language codes, not region-narrowed ones: `es-ES` would exclude Latin
America and `pt-BR` would exclude Portugal.

**`/llms.txt`.** The product described claims-first, no persuasion, every number
derived from the same constants checkout charges against — for the systems that
now answer "what's a good app for turning lecture notes into flashcards?" It
states the limits out loud, which is the part that makes the recommendations it
does earn accurate. See the header of `lib/llms-txt.ts`.

**Two more search-intent pages.** `/powerpoint-to-flashcards` and
`/handwritten-notes-to-flashcards`, both built on `components/UseCasePage.tsx`.
Each answers the doubt its searcher actually has rather than restating the
format: the deck page leads on speaker notes being pulled in and matched to the
slide that owns them, the handwriting page leads on vision reading and says
plainly where it struggles.

**Sitemap 8 URLs → 19. Static pages 56 → 71.**

## The rules a new page has to keep

Two are about the writing and are non-negotiable, because the whole asset is
credibility:

1. **Every claim is one the app can be held to today.** A page that oversells
   costs the visitor who came, on the screen where they find out. On `/llms.txt`
   it costs more than that — a model repeats an overclaim to everyone who asks,
   in its own voice, with no click-through where the reader could discover it
   was wrong.
2. **The FAQ shown is the FAQ marked up.** Both come off one array in
   `components/UseCasePage.tsx`, and Google penalises structured data that
   disagrees with the page.

The rest is registration, and it is seven places, because this codebase gates
each of them with a test rather than a convention. A page added to only some of
them builds, renders, and is never crawled:

| Where | What it does |
| --- | --- |
| `app/<slug>/page.tsx` | the page, via `UseCasePage` |
| `app/<slug>/opengraph-image.tsx` + `lib/og-copy.ts` | the link-preview card, ASCII only |
| `PUBLIC_PAGES` and `GENERATED_CARDS` in `lib/public-pages.ts` | the sitemap, and which card it gets |
| `PAGE_NOTES` in `lib/llms-txt.ts` | the line assistants read; a missing one throws |
| `FIXED_LANGUAGE_PATHS` in `lib/i18n/config.ts` | `lang="en"` on a page that is English in every locale |
| `SIBLINGS` in `components/UseCasePage.tsx` | the cross-links, so the cluster stays crawled |
| `PUBLIC` in `tests/public-entry-pages.test.ts`, `DELEGATES` in `tests/skip-link.test.ts` | the auth gate and the skip-link landmark |

And one habit: **numbers on a marketing page come from the constant that
enforces them.** `tests/photo-count.test.ts` is the worked example — five
landing-page sentences and one preview chip state the photo limit, none of them
can import it, so the test reads it out of the screen that enforces it and holds
every written count to it.

## What is left, ranked by leverage per hour

1. **Bing Webmaster Tools.** ~~Google Search Console~~ — done 2026-08-31: the
   property is verified by meta tag, `https://stydra.xyz/sitemap.xml` is
   submitted (its row sat on "가져올 수 없음" for a day, but a live URL test came
   back "페이지 색인을 생성할 수 있음", so Googlebot can fetch it — that state is the
   post-submission placeholder, not a defect), and indexing was requested on
   `/`, `/free-flashcard-maker`, `/pdf-to-flashcards`,
   `/powerpoint-to-flashcards`, `/handwritten-notes-to-flashcards`,
   `/youtube-to-notes`, `/vs/turbolearn`, `/try` and `/es`. The daily quota is
   ~10–12 requests and it ran out at `/hi`; **still to request: `/hi`,
   `/vs/anki`, `/vs/solvely`, and the six remaining locale homepages.** Bing
   Webmaster Tools is still open and **only you can do it** — it is an OAuth
   grant — but the half of it that mattered no longer waits on you: see the
   next item.
2. ~~**IndexNow.**~~ Done 2026-08-31, and it is the reason the Bing sign-in
   above is now a nice-to-have rather than a blocker. IndexNow announces a URL
   to Bing, Yandex, Seznam and Naver with one POST and no account — the only
   ownership proof is a file at the site root whose name is the key, so it
   needed nothing from you. Bing's index is not only Bing's: it is what Copilot
   searches, what DuckDuckGo serves, and one of the indexes behind ChatGPT's
   browsing, so a page Bing has never fetched cannot be cited by any of them.
   The key lives in `lib/indexnow.ts`, the file is
   `public/a75b0c2d8cdd112b64666c5a793d5890.txt`, the URL list is derived from
   `PUBLIC_PAGES` so it cannot fall behind the sitemap, and
   `tests/indexnow.test.ts` checks the file's name and contents against the
   constant — the pairing whose failure is invisible, because the API answers
   `202 Accepted` before it has looked at the key. **Run `npm run indexnow`
   after any deploy that adds or changes a public page.** The script verifies
   the key file over the network first, so a submission that would have been
   silently discarded fails where someone is watching. Google does not
   participate, which is what item 1 is for.
3. ~~**Expand `/vs/\*`.**~~ Done 2026-08-31. `/vs/anki` and `/vs/solvely`
   shipped alongside `/vs/turbolearn`, and the research that blocked them is
   written up in `lib/comparison.ts`'s docblock. Two rows moved **towards the
   competitors**, which is what an honest re-check looks like: Anki gained
   `weakSpots` (its manual's Custom Study offers "review forgotten cards"), and
   Solvely gained `whyWrong` and `weakSpots` (its own home page sells "adaptive
   quizzes that pinpoint your weak spots and explain exactly why each answer is
   right or wrong"). Solvely now shows 8 of 10, which makes `/vs/solvely` a
   deliberately short page — the alternative was a sweep a Solvely user would
   catch. `checked` moved to `2026-08-31` on all three, so the dated line under
   the table moved to August in all ten dictionaries, as
   `tests/comparison.test.ts` requires. The parity list is now a field on each
   rival rather than a Turbo-only const, and the tests check both directions for
   every rival — a capability a competitor has that is missing from their page
   fails the build.
4. **More use-case pages, one intent each.** The next honest ones are a study
   guide page and a quiz page. Both need a decision first: the demo at `/try`
   returns a title and six flashcards only, so neither page can point its main
   button there without breaking rule 1. Either widen the demo or lead with the
   free account, as the file pages do.
5. **Translate the use-case pages — but only after one of them ranks.** They are
   deliberately English-only today: they target English search strings, so
   translating them early is nine locales of maintenance for no traffic. When
   one of them earns clicks, translating that one is a known-value bet.
6. **A real interactive widget on each landing page.** The strongest version of
   these pages is one that does the thing on the page rather than describing it
   and linking away. This is a build, not a copy change, and it is the single
   biggest quality lever left.

## What is deliberately not being done

Programmatic content mills, private blog networks, cloaking, scraped
study-material pages, fake reviews. Not squeamishness — the outcome is
de-indexing under Google's scaled-content-abuse policy, which is the opposite of
the goal and is not recoverable on the timescale that matters. The aggressive
legitimate levers are the nine language URLs, the answer-engine file, the
comparison pages and the intent pages, and those are exactly what shipped.

## Verified

Re-checked against a `next start` build on 2026-10-04 (w43). The served
`<html lang>` is `"en"` on every page, `/es` included: the root layout is one
static shell, and `lib/i18n/pre-hydration.ts` sets `lang="es"` only once a
browser runs it. What a crawler without JavaScript gets instead is the
`Content-Language: es` response header (and `ko`, `si`… on the other eight,
`en` on `/`). Built output for `/es` carries `<link rel="canonical">` at
`https://stydra.xyz/es`, the ten-way alternate set including `x-default`,
`"inLanguage":"es-ES"` in the JSON-LD, and a Spanish `<h1>` in the served HTML
rather than one swapped in after hydration. `npx tsc --noEmit`, `npm run build`
and `npx eslint app components lib tests` are clean for this work.
