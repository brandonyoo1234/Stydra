# TRUST — would a stranger type a card number into this?

Audit date 2026-09-18. Read-only: live production browsed signed out at 375x812
and at desktop, plus the repo at the commit on `main` (6ae5d02). Nothing was
signed into, bought, submitted or accepted. No source file was edited.

The short answer: **it looks like a business, not a project.** The head is
correct, the 404 is styled, the og:image renders, the Terms name a governing
law and a real human, the privacy page is better than most funded startups'.
The failures are not "this looks fake" — they are "there is no evidence anyone
else is here, and the promise I'd rely on to take the risk is written in a way
I can't act on."

## Executive summary — ranked by cost in lost buyers

0. **Verdict: credible surface, no social floor.** A stranger gets a clear
   product in ten seconds and a competent-looking site; what they never get is
   a reason to believe they are not the first person here.
1. **U1 — Nothing on any public page shows another human.** The page says so
   out loud and honestly, which is admirable and still not proof. Highest cost:
   a student will not be first.
2. **U2 — The refund promise names a channel it does not give you.** The
   landing pricing says "Email us within 7 days" and prints no address; the
   address only appears on `/upgrade`, which a stranger cannot reach without
   making an account first.
3. **U3 — Nine of the ten landing pages carry live $7.99 buy buttons and have
   no Terms link, no Privacy link, no contact and no footer at all.** Those nine
   are the ad markets (Sri Lanka, India, LatAm).
4. **U4 — `/try`, the page paid traffic is being pointed at, never states the
   price and never links Terms.** The first time money is mentioned is after
   an account exists.
5. **U5 — The three buy buttons are 39px tall at 375px**, under the 44px floor
   the rest of the app's own links are coded to.
6. **U6 — GDPR-POSTURE.md is stale in the safe direction, and the FAQ
   out-claims the privacy page** on AI training. Doc risk, not buyer risk, but
   one of these two sentences is unbacked.
7. **U7 — Maintenance tells: clean, with three absences.** No `/about`,
   `/contact` or `/pricing` route exists; each 404s.
8. **U8 — A signed-out `/pack/<id>` link flashes "Loading pack…" and then dumps
   the visitor on a login form** with no explanation of what they were sent.
9. **U9 — The free demo is one per visitor ever, and degrades to one per IP**
   if a DB column is missing — on a mobile carrier that is one per carrier.
   Whether it is degraded in production: **not checked.**

---

## U1 — No evidence another human uses this

### What a stranger sees

Above the fold at 375px, signed out, on `https://stydra.xyz`:

- eyebrow: "Notes → flashcards + a quiz in about 20 seconds"
- headline: "Stop re-reading. **Start remembering.**"
- sub: "Paste notes, PDFs or lectures. Stydra quizzes you until it sticks."
- first CTA: **"Try it free — no account →"** (`/try`), second "Start free"
  (`/auth?mode=signup`), then "Free plan · No card required".

That answers *what is this*, *who is it for* (implicitly: students) and *what
to do next* without scrolling. Price is **not** above the fold — you scroll
past six sections to reach it. That is the right trade; the ten-second job is
done.

What is answered nowhere, at any scroll depth, is *who else is here*. There is
no count, no testimonial, no name, no screenshot of a real pack, no link to a
finished pack, no logo wall, no "made by". The page addresses this directly:

> "Stydra is new, so you won't find invented five-star reviews on this page.
> Try it on your own notes and judge it yourself."
> — `lib/i18n/dictionaries/en.ts:1884`, rendered at `app/landing-page.tsx:879`

Keep that sentence. It is the most trustworthy thing on the page and it should
outlive every change below. But it is a disclosure of the absence, not a
substitute for it, and a student reading it learns that they would be first.

The only human identification anywhere on the site is in §16 of the Terms:

> "Stydra is operated by an individual based in Seoul, Republic of Korea,
> rather than by a company…"
> — `app/terms/page.tsx:252`

That is honest and it is buried three clicks deep in legal text.

### The concrete change

Three things the code can honestly show **today**, none of which invents a user:

1. **Publish the canned pack as a permanent, crawlable page.** A complete
   sample pack already exists in all ten languages —
   `lib/demo-packs/{en,es,fr,pt,de,hi,zh,ja,ko,si}.ts` plus
   `lib/demo-packs/sample-notes.ts`, ~59 lines each, sixteen cards — and today
   it is only reachable by pressing "No notes on you? See it work on sample
   notes" inside `/try`. Render it at a stable URL (e.g. `/example`) using the
   existing signed-out pack renderer in
   `app/share/[share_id]/SharePackView.tsx`, label it "a sample pack, made by
   us, from the notes above", and link it from the hero as a third, quiet link:
   "or look at a finished pack first". This is *real output*, it costs no
   claim, and it is the single cheapest thing on this list.
2. **Put the maker on the landing page.** One line and a name, matching what
   Terms already discloses: built in Seoul by one person, here is how to reach
   them. An anonymous site asking for a card is a different object from a
   named person's site asking for a card, and this claim is already true and
   already published — it is just published in the wrong place.
3. **Link one real shared pack that belongs to the owner**, through the
   existing `/share/[share_id]` machinery (`app/share/[share_id]/page.tsx`
   already renders a full pack to a signed-out stranger with its own OG image).
   Label it as the owner's own. That is a real artifact, not a claimed user.

**Do not** ship: a user count (99 accounts / 36 pack-makers / 59 packs is a
number that costs more than silence), star ratings, testimonials, "join
thousands", or a "trusted by" row. The honesty line above makes all of those
actively worse than nothing — the page would be caught contradicting itself.

### What could go wrong

A sample pack page is a new indexable URL of AI-generated content; keep it out
of the sitemap or mark it `noindex` if thin-content risk matters, and keep its
subject far from the `/vs` pages so it does not cannibalise them. Naming the
maker is irreversible in the sense that it ties a personal identity to the
product publicly — that is the owner's call, not an engineer's, and it should
be asked rather than assumed. (Note: the owner's personal Gmail is already
public on `/terms`, `/privacy`, `/upgrade` and all three `/vs` pages —
`app/vs/turbolearn/page.tsx:292`, `app/vs/anki/page.tsx:296`,
`app/vs/solvely/page.tsx:300` — so identity is already partly disclosed. That
is the known item and is not re-litigated here. No *other* personal data leaks
were found: no phone number, no street address, no school, no alt accounts, in
`/terms`, `/privacy`, the landing pages, `/llms.txt`, `/robots.txt` or the
21-URL sitemap.)

---

## U2 — The refund promise names a channel it does not give you

### Evidence

The English landing page's pricing section closes with, verbatim:

> "**Try it risk-free.** Not for you? Email us within 7 days of your first
> payment for a full refund. Cancel any time from your account — your plan runs
> to the end of the period you've paid for."

Source: `lib/i18n/dictionaries/en.ts:320` (`landing.pricing.riskBody`),
rendered at `app/landing-page.tsx:946-953`. Scanned live at 375px: the landing
page contains **zero `mailto:` links** and the string
`brandonyoo3147@gmail.com` does not appear on it. So the sentence instructs the
reader to email an address the page never supplies.

`/upgrade` does it correctly — the same `riskBody` is rendered at
`app/upgrade/page.tsx:361-375` with the address printed immediately after it,
which I confirmed live:

> "…for a full refund. Cancel any time from your account — your plan runs to
> the end of the period you've paid for. brandonyoo3147@gmail.com"

But a signed-out stranger cannot reach `/upgrade` from the landing page: every
plan CTA points at `/auth?mode=signup&redirect=%2Fupgrade%3Fplan%3Dpro`. The
one page that answers "how do I undo this" is behind the account wall.

The support story compounds it. Terms §16 says:

> "Email is the only contact channel and it reaches that person directly."
> — `app/terms/page.tsx:252`

That contradicts the landing page, which offers "Ask us directly — we read
everything" pointing at `/feedback` (`app/feedback/page.tsx`, a Supabase-backed
form that works signed out — verified live at
`https://stydra.xyz/feedback`). And per the ground truth, outbound mail from
`stydra.xyz` bounces on domain reputation, so a refund conversation that starts
by email ends in a personal Gmail thread — which works, but is not what §16
describes and is not what a buyer expects from a paid product.

For the record, the legal surface itself is unusually complete:
`app/terms/page.tsx:147` (cancellation), `:148` (7-day refund, Korean consumer
statute named), `:143`/`:145` (Lemon Squeezy as processor, taxes at checkout),
`:232` (governed by the laws of the Republic of Korea), `:226` (closing the
account does not cancel the subscription — stated in bold, which most products
hide). `components/CheckoutTrust.tsx` relocates the refund/processor/discount
lines to all ten places a checkout can be opened from. The problem is not that
the content is missing; it is that the one line a buyer acts on is unactionable
on the page where the decision is made.

### The concrete change

1. Make the refund line's "Email us" the address, as a `mailto:` link, on the
   landing page — `app/landing-page.tsx:946-953` should render the same
   address `app/upgrade/page.tsx:361-375` already does. One key, one
   interpolation, ten dictionaries get a `{email}` hole rather than new copy.
2. Reconcile Terms §16 with reality: either say "email or the feedback form at
   /feedback", or drop `/feedback` from the landing page. Right now a reader
   who checks both finds the product contradicting itself about how to reach
   it, which is exactly the check a suspicious buyer runs.
3. Move the contact route next to the money. The footer does carry
   "Feedback" → `/feedback` (`app/landing-page.tsx:1081-1084`), but it sits in
   the **Product** column between "FAQ" and the guides; the "Account & legal"
   column (`:1111-1142`) is Log in, Get started, Privacy, Terms, Your privacy
   choices — no contact. A buyer looking for "how do I reach a human about
   money" looks in the legal column and does not find one. Add it there too.

### What could go wrong

A raw `mailto:` on the highest-traffic page is a spam magnet, and in an
Instagram webview `mailto:` often does nothing at all — which is 77% of the
paid traffic. Prefer: print the address as text with the existing
`components/CopyEmail.tsx` copy-button behaviour (already built, already
handles clipboard refusal), and put the `/feedback` link beside it so there are
two routes and neither depends on a mail client existing.

---

## U3 — Nine of ten landing pages have no legal surface at all

### Evidence

`/si`, `/es`, `/fr`, `/pt`, `/de`, `/hi`, `/zh`, `/ja`, `/ko` all render the
same component: `app/si/page.tsx` → `components/LocalizedLanding.tsx`. Its
entire page ending is `components/LocalizedLanding.tsx:701-724` — a `<nav>` of
the other nine languages, and one line of copyright. There is no `<footer>`.

Measured live on `https://stydra.xyz/si` at 375x812:

```
hasTermsLink:    false
hasPrivacyLink:  false
hasFeedbackLink: false
footerEl:        false
```

Every link on the page is either another locale's homepage, `/auth`, or `/try`.
Meanwhile the same page renders the full three-plan pricing table — I read
`$7.99 / මසකට` and a live "Pro ලබා ගන්න" button pointing at
`/auth?mode=signup&redirect=%2Fupgrade%3Fplan%3Dpro&lang=si` — so these pages
sell a subscription with no Terms, no Privacy Policy, no contact and no company
identity reachable from them.

The refund sentence *is* present in Sinhala (it is passed as the pricing
section's description at `components/LocalizedLanding.tsx:604`), and it also
says "email us within 7 days" — on a page that contains no address and no
contact link of any kind. U2 is strictly worse here than in English.

This is the ad surface. GDPR-POSTURE.md's own decision line limits campaigns to
"Sri Lanka, India, Brazil, the rest of Latin America, the United States" — four
of those five read `/si`, `/hi`, `/pt`, `/es` rather than `/`.

### The concrete change

Extract the English footer (`app/landing-page.tsx:1111-1152`) into a shared
component and render it from `components/LocalizedLanding.tsx` in place of the
bare language nav, keeping the language nav inside it. The minimum is four
links: Privacy, Terms, contact/feedback, and privacy choices — all four already
have dictionary keys (`landing.footer.privacy`, `landing.footer.terms`,
`landing.footer.feedback`, `common.privacyChoices` at
`lib/i18n/dictionaries/en.ts:352-360` and `:86`), so this costs no new
translation in any of the ten languages.

### What could go wrong

`/terms` and `/privacy` are English-only by design — `components/CopyEmail.tsx`
documents the decision ("whose bodies are untranslated legal text"). So a
Sinhala reader who follows the new link lands on an English contract. That is
still strictly better than no link, but the link should be honest about it:
label it, or add one translated sentence at the top of `/terms` saying the
contract is maintained in English. Do not machine-translate a contract.

---

## U4 — `/try` sells nothing and discloses nothing

### Evidence

`https://stydra.xyz/try` at 375x812, signed out, is the whole page:

- "One free pack — no signup, no card"
- "Paste your notes — 6 real flashcards in seconds."
- a textarea, then "Get my 6 flashcards", "Notes on paper? Use a photo
  instead", "No notes on you? See it work on sample notes"
- two footnotes, the second: "We don't keep what you paste here — it only goes
  to the AI that builds your cards. **Privacy** (opens in a new tab)"

That is a good demo page and the privacy footnote is exactly right for the
moment. But: **no price appears anywhere, and there is no Terms link.** The
`<head>` is clean and complete (title, description, its own og:image at
`/try/opengraph-image`, no stray `robots` tag) — this is not a sloppy page, it
is a deliberately minimal one.

Per the conversion-funnel ground truth, AD 4 points here. So the paid path is:
ad → `/try` → build a pack → "Save my 6 cards" → `/auth`. Money is first
mentioned after an account exists. `/auth` does carry "By signing up, you agree
to our Terms of Service and Privacy Policy" (observed live), so the legal
consent moment is covered — the commercial disclosure is not.

### The concrete change

One line under the save CTA on `/try`, in all ten locales: "Free plan, 3 packs
a month, no card. Pro is $7.99/mo if you want more." Plus a Terms link beside
the existing Privacy link in the micro-footer. A stranger who learns the price
*before* making an account is a stranger who does not feel switched on later,
and the ground truth says the bottleneck is return, not the paywall — a price
seen early costs nothing and removes a later surprise.

### What could go wrong

`/try`'s copy is under the pre-registered freeze for the destination split. A
price line is copy on `/try` and therefore **must not ship until that split is
resolved or explicitly released** — read the freeze rule before implementing,
do not recall it. Until then this is a queued change, not a ready one.

---

## U5 — The buy buttons are 39px at 375px

### Evidence

Measured on the live landing page at 375x812 (every `a`/`button`/`input` with a
box smaller than 44px in either axis):

| control | height | width |
|---|---|---|
| "Get started" (Free plan CTA) | 39px | 279px |
| **"Get Pro"** | **39px** | 277px |
| "Get Max" | 39px | 279px |
| header "Try free" | 35px | 79px |
| header "Log in" | 36px | 56px |
| language globe button | 30px | 56px |
| "Ask us directly" (inline) | 17px | 97px |

Eleven controls in total. The rest of the page is coded to the floor
deliberately — the footer links all carry `min-h-11 min-w-11`
(`app/landing-page.tsx:1100-1142`), so the app knows the rule; the plan CTAs
are the exception.

Everything else at 375px is clean, and I want to be precise about that because
it is the opposite of what a phone audit usually finds:

- **No horizontal overflow.** `documentElement.scrollWidth === clientWidth ===
  375` on both `/` and `/si`. The 3936px subject marquee is correctly clipped
  by its container; nothing escapes.
- **Smallest prose is 12px**; the only 11px text is inside mock UI chrome
  ("stydra — new pack", "2:04"), which is decorative and reads as such. Nothing
  illegible.
- **No console errors and no 404 sub-resources** on a fresh load (60 requests,
  all 200; font-preload warnings from the service worker only).
- **`BrowserHint` is real and wired.** `components/BrowserHint.tsx` renders a
  dismissible strip offering the current URL — query string intact, `?lang=`
  written in — for a copy-paste escape from Instagram/Facebook/Threads/TikTok/
  KakaoTalk/LINE webviews, detected by `IN_APP_TOKENS` in `lib/webview.ts:66`
  through `lib/use-in-app-browser.ts`. It is a client-side `useEffect` on
  `navigator.userAgent`, and the audit browser cannot present an Instagram user
  agent, so **whether it actually fires in a real IG webview was not checked** —
  only that the detection list and the wiring are correct and conservative.

### The concrete change

Give the three plan CTAs the same `min-h-11` the footer links already have.
Five characters per button, three buttons.

### What could go wrong

Almost nothing — the cards have vertical room. The header controls (35/36/30px)
are tighter to fix without reflowing the nav; leave them unless the plan CTAs
prove insufficient.

---

## U6 — GDPR-POSTURE.md is stale, and the FAQ out-claims the privacy page

### Evidence

`GDPR-POSTURE.md` says, in "Posture B — a real consent mechanism (specced, not
built)", and its decision line (dated 2026-08-25) records "the organic-EU gap
is closed by: **A2 — accepted, knowingly**."

The shipped code is Posture B. `components/ConsentStrip.tsx` is rendered from
`app/layout.tsx:332`; it reads a "pending" state that is "reachable only behind
the region cookie proxy.ts writes from `x-vercel-ip-country`", and gates
`bootPixel` on the answer. The live `/privacy` says so in the reader's face:

> "**In the EEA and the UK, we ask first.** A strip appears the first time you
> arrive and asks whether measurement is allowed. Until you accept, the Meta
> pixel is not loaded, nothing is sent to Meta, and our own event log records
> nothing either…"

and

> "We honour Global Privacy Control (GPC) signals: when your browser sends one,
> we do not load the Meta pixel or send events to Meta."

`/privacy#choices` exists and carries a live opt-out switch
(`components/PrivacyChoices.tsx`, rendered at `app/privacy/page.tsx:222`), and
the disclosure names `_fbp`, `_fbc`, `stydra_anon`, the SHA-256 email hash and
the exact page allowlist. The shipped pages are **better** than the document
claims. Nobody reading GDPR-POSTURE.md today would know that.

Second, smaller item, pointing the other way. The landing FAQ promises:

> "Your notes and packs belong to you. They're never sold and **never used to
> train AI models** — they're only sent to the AI provider that builds your
> pack."
> — `lib/i18n/dictionaries/en.ts:344`

The privacy page never says this. The string "train" does not occur in
`app/privacy/page.tsx` at all. What it says is:

> "We provide the AI Products through a third-party service provider ('AI
> Service Provider'): **Anthropic**. Your input, output, and personal
> information will be shared with and processed by this AI Service Provider."
> — `app/privacy/page.tsx:358`

Retention *is* covered properly (`app/privacy/page.tsx:371-375`: data is kept
for the life of the account; closing it deletes packs, progress, exam dates,
deep dives, settings and profile). The gap is narrow and specific: the marketing
page makes a training claim the binding document does not make.

### The concrete change

1. Update GDPR-POSTURE.md's Posture B section and decision line to record that
   the consent mechanism shipped, with the date and the files
   (`components/ConsentStrip.tsx`, `proxy.ts`, `lib/pixel-boot.ts`). Leave the
   history; add the outcome. A stale decision doc is how a future engineer
   re-decides something already decided.
2. Either add the no-training sentence to `app/privacy/page.tsx` §5 (it is
   backed — Anthropic's API does not train on API inputs by default), or soften
   the FAQ to what the privacy page supports. The two documents should not
   differ on what happens to a student's notes.

### What could go wrong

(1) is documentation only. For (2), adding a no-training commitment to the
privacy policy is a binding promise about a third party's behaviour — it should
be worded as "our AI provider does not train on your material under the terms
we are on", not as an unqualified guarantee, so it stays true if the contract
changes.

---

## U7 — Does it look maintained? Mostly yes

Every tell a suspicious reader checks, checked:

| tell | result |
|---|---|
| page title | `Stydra — Stop re-reading. Start remembering.` — not "Create Next App" |
| meta description | present, specific, 160-ish chars |
| canonical + hreflang | present, all 10 locales + `x-default` |
| og:image | `https://stydra.xyz/opengraph-image` → **200, image/png, 73KB, renders correctly** (dark card, logo, headline, four feature pills) |
| twitter card | `summary_large_image`, own title/description/alt |
| favicon | `/favicon.ico` → 200, 9KB, `image/vnd.microsoft.icon`; `apple-touch-icon` + `manifest.json` present |
| copyright year | "© 2026 Stydra. All rights reserved." (`lib/i18n/dictionaries/en.ts:359`) — current |
| footer links | 29 links on the landing page, **zero broken** |
| console | no errors, no 404 sub-resources on a fresh load |
| blog / changelog | none exists, so none has visibly gone stale |
| share page `<head>` | per-pack `generateMetadata` with three distinct branches (live / missing / unavailable), each setting its own title, og and robots — `app/share/[share_id]/page.tsx:29`. A dead share link returns 404 with `robots: noindex` and its own honest preview copy. |

Three absences a buyer may notice: `/about`, `/contact` and `/pricing` all
return 404 (as do `/blog`, `/changelog`, `/refund`). `/pricing` in particular is
a URL people type and guess; it 404s rather than redirecting to `/#pricing`.

**Concrete change:** add redirects in `next.config.ts` for `/pricing` →
`/#pricing` and `/contact` → `/feedback`, and consider a one-screen `/about`
carrying the U1 "who made this" content. **Risk:** each new route is a new URL
in the crawl contract — `tests/crawl-contract.test.ts` enforces one-route-one-
URL, so redirects are the cheap form and a real `/about` needs a sitemap entry
and a test update.

---

## U8 — A signed-out `/pack/<id>` link flashes, then dumps you at a login form

### Evidence

`https://stydra.xyz/pack/00000000-0000-0000-0000-000000000000` signed out
returns **200** with `<title>Study pack · Stydra</title>` and a server-rendered
body of exactly: the Stydra header, "← My packs", and "Loading pack…". Three
seconds later the client resolves and replaces the page with `/auth` ("Welcome
back / Sign in or create an account to start studying"), title `Sign in ·
Stydra`.

`/pack/` is `Disallow:`-ed in `robots.txt`, so this is not an SEO problem — it
is a person problem. A classmate handed a `/pack/` URL instead of a `/share/`
URL (easy to do: it is what is in the address bar while studying) gets a
loading state, then a login wall, with nothing anywhere saying what they were
sent or that a `/share/` link exists. Compare the `/share/` path, which is
handled beautifully: dead share ids get their own 404 with their own preview
copy ("The link may have expired. Make your own study pack on Stydra — free, no
card.").

The generic 404 itself is good and worth recording as a pass — `/xx`,
`/this-page-does-not-exist` and `/share/nope-not-real` all render the styled
page from `app/not-found-view.tsx`: "404 — This page didn't stick. The page
you're looking for doesn't exist or has moved. Your packs are safe — head back
and keep studying." with two buttons. No stack trace, no unstyled Next.js
default, correct title and `robots: noindex`. **Not checked:** whether the 404
body is translated — the Sinhala 404 was not sampled.

### The concrete change

When `/pack/<id>` resolves to "not yours / not signed in", render a short
explainer instead of bouncing to `/auth`: "This pack belongs to someone's
account. If a classmate sent you this, ask them for the **share** link — it
opens without an account." Plus a `Try it free` button. That turns a dead end
into the acquisition loop the share system was built for.

### What could go wrong

Do not leak whether the id exists. The copy above is safe because it says the
same thing for a real private pack and for a nonexistent one.

---

## U9 — One demo per visitor, ever — and possibly one per carrier

### Evidence

`lib/anon-quota.ts:42`: `export const ANON_PACKS_PER_IP = 1;` — documented as
"One demo pack per visitor, ever — not per day." The enforcement at
`lib/anon-quota.ts:336` prefers a per-browser cookie (`anon_id`) and falls back
to per-IP, with this warning in the fallback path:

> `"[try] anon_try_usage.anon_id is missing — run db/anon-try-cookie.sql; until
> then the demo cap is one per IP, which is one per mobile carrier"`

The refusal copy differs by branch. `ip_velocity`/`ip_daily`/`global_limit` get
a neutral "The free demo has hit today's limit" (`app/api/try/route.ts:117-124`)
— deliberately, per the comment there. But `ip_limit` gets the accusatory one
(`app/api/try/route.ts:127-135`):

> "You've already used your free demo pack. Create a free account to keep
> building — it's still free, no card needed."

I observed exactly that error in the browser console on this machine. **I
cannot attribute it to a fresh visitor** — the tab had prior `/try` use from
another session before this audit began, so it is consistent with the cap
working correctly. Whether `anon_try_usage.anon_id` exists in production, and
therefore whether the cap is per-browser or per-carrier-IP, was **not checked**
(it would need a DB read I did not take).

### The concrete change

Confirm `db/anon-try-cookie.sql` is applied in production — the one-line check
is whether the `[try] anon_try_usage.anon_id is missing` warning appears in
Vercel runtime logs (the Vercel CLI is signed in on this machine). If it is
missing, applying it is the whole fix. Separately, the one-per-visitor-forever
rule means a student who demoed last week and comes back to show a friend is
told they have "already used" it; consider whether the returning-visitor case
should get the neutral sentence plus the sample-pack offer instead.

### What could go wrong

Raising the cap turns the demo into an unlimited free tier — the code comment
at `lib/anon-quota.ts:23-40` says this was already tried and reverted, and the
number is baked into singular grammar in all ten dictionaries. Do not change the
number; change which sentence a returning visitor sees.

---

## The one thing to do first

**U1, item 1: publish the canned sample pack at a permanent, no-signup URL and
link it from the hero.** The content already exists in all ten languages, the
renderer already exists, it invents nothing, it is not under the `/try` copy
freeze, and it is the only change here that puts *real finished output* in
front of a stranger before they are asked for anything at all.

---

## U4's freeze: released 2026-09-18, verified not recalled

The rule is META-ADS-RUNBOOK.md:445 — "no changes to any funnel surface between
launch and readout." It protects a measurement. So the question is not what the
rule says, it is whether a measurement is running.

`ads_get_ad_entities` on account 943554044723985, all five ads, 2026-09-18:
every one `effective_status: PAUSED`. Nothing has delivered in seven days. The
destination split the freeze was written for (runbook:1370) never ran — the ads
were shut off on 2026-09-13, the day it would have fired.

There is no readout pending because there is no launch running. **U4 is
releasable.** If the owner restarts a campaign, the freeze comes back with it
and `/try` copy is frozen again from that moment — this release is for the
current dark period, not forever.
