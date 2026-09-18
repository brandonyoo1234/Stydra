# RETURN — why 25 of 37 pack-builders never come back

Wave 3 audit. Read-only pass over the first session, end to end, judged as a
stranger arriving from an ad. One question: what in the code costs the second
session?

Ground truth taken as given, not re-derived: 99 accounts, 37 ever built a pack,
25 of those built exactly one and never returned, 27 active in 30d, 59 packs, 0
paying. The bottleneck is return, not the paywall.

---

## Executive summary — ranked by expected impact on second-session rate

1. **N1 — The only screen in the app that names the return day is gated behind rating all 25 cards.** `allDone = deck.left === 0` (`app/pack/[id]/page.tsx:408`). Quit at card 10 and Exit shows nothing: no tally, no date, no calendar link, no install hint.
2. **N2 — There is no resume.** `studyPairs = pairsOf(studyableCards(packRow))` (`app/pack/[id]/page.tsx:1218`) ignores `card_progress` entirely, so returning to a half-done pack re-deals all 25 cards from index 0. The unrated cards are invisible on every button.
3. **N3 — The first session is 25 cards, the longest deck the app ever deals, and it is dealt to the newest account.** `firstPack ? PLAN_CARDS.pro` (`app/api/generate/route.ts:104`). There is no shorter first run and no natural stopping point before 25.
4. **N4 — Nothing in the first session says, in words, that the cards come back.** The screen that does say it (`/`, the due hero) is not on the first-session path at all: signup → `/onboarding` → `/upload` → `/pack/{id}?study=1` → back to the pack page.
5. **N5 — `/review`'s own summary never names a return day either.** `nextReview()` (`lib/next-review.ts:46`) has exactly one caller in the whole codebase, on the pack page. The daily-review screen — the one a returning student lands on — ends with "Back to dashboard".
6. **N6 — The first screen after first success announces the downgrade.** `upload.firstPackWasPro`: "That was your first pack, built at full Pro size. Free packs after it make 10 cards." (`app/upload/page.tsx:1514`).
7. **N7 — The completion screen promises a date the database may not hold.** `setCardProgress` updates local state whether or not the write landed (`app/pack/[id]/page.tsx:1587-1596`), so "Next review: Thursday (25 cards)" renders over a session that failed to save.
8. The error paths are genuinely well defended — extraction, quota, truncation, stall, deadline, empty pack, failed save all have translated student-facing copy with refunds. Question 5's answer is that the *silent* failure is not an error; it is N1 and N7.
9. Everything below is client-side and needs no migration, no column, no env var, no email.
10. **Implement N1 first.** It is ~15 lines, touches one file nobody in batch B owns, and it is the difference between 25 students seeing a return date and 25 students seeing nothing.

---

## N1 — The return date is gated behind a perfect 25-card run

### What the code does

The pack page's `StudyMode` overlay computes progress as *cards rated*, never
position:

- `app/pack/[id]/page.tsx:405` `const deck = deckProgress(rated, total);`
- `app/pack/[id]/page.tsx:408` `const allDone = deck.left === 0;`

Everything that constitutes "you finished something" lives inside that branch:
the "Session complete" heading, the easy/medium/hard tally, `pack.focusNext`,
the Pro offer, and — the one that matters here — `SessionNextSteps`:

- `app/pack/[id]/page.tsx:510` `{nextSteps && deck.done > 0 && <div className="mt-8">{nextSteps}</div>}`

`SessionNextSteps` is the only component in the app that says the return day out
loud. Its own docblock names this exact problem (`components/SessionNextSteps.tsx:22`):
"25 of the first 37 accounts built one pack and never came back, and this is the
screen they were last on." It renders `pack.nextReviewCards` — "Next review:
{date} ({count} cards)" — plus an exam-date setter, two Google Calendar links
pointing back at `/pack/{id}?study=1`, and an iOS install hint
(`components/SessionNextSteps.tsx:110-118`).

It is rendered exactly once, at `app/pack/[id]/page.tsx:2275`, and passed to all
four overlays. All four put it behind `allDone`.

The other exit is the header button, live for the whole session:

- `app/pack/[id]/page.tsx:457` `<button onClick={onExit} className="btn-ghost px-4 py-2 text-sm">{t("pack.exit")}</button>`
- `app/pack/[id]/page.tsx:762` — the same button in `RecallMode`.

`onExit` is `() => setStudyMode(false)` (`app/pack/[id]/page.tsx:2310`). It
unmounts the overlay. Nothing is drawn on the way out.

### What a stranger sees

They land on `/pack/{id}?study=1` from the upload screen's green banner. A
25-card deck deals. They rate ten cards, get bored or get called away, and press
Exit — or close the tab, which is the same thing minus the button. They are
returned to a page of flashcards to scroll. The app has just written ten
`next_review` dates into Postgres and has told them about none of them.

The session state is thrown away on the way out, too — `rated` is component
state (`app/pack/[id]/page.tsx:381`, `useState<RatedCards>(NOTHING_RATED)`) and
`restart()` resets it (`:443`). Nothing is persisted, so the tally they were
half-way through cannot be reconstructed.

### The change

Ungate `nextSteps` from `allDone`. Two edits in `app/pack/[id]/page.tsx`:

1. Render the block on exit as well as on completion. The cheapest shape that
   does not fight the overlay's focus management: when `onExit` fires and
   `deck.done > 0`, swap the card for the summary panel instead of unmounting —
   i.e. an `exiting` state that forces the `allDone` branch, with the heading
   switched from `pack.sessionComplete` to a new key ("Paused — {done} of
   {total} rated") and `pack.reviewedAll` swapped for a count of what was rated.
   `SessionNextSteps` itself needs no change: `next={nextReview(cardProgress, today)}`
   already reads the live rows, including the ten just written.
2. Keep the existing `deck.done > 0` guard on it, so a deck nobody answered
   still exits straight out.

New i18n keys go in all ten dictionaries plus `SENT_VARS` is untouched (no new
route code). No schema change, no env var, no email.

### What could go wrong

- **An exit that does not exit.** A student pressing Exit expects the overlay to
  close; a panel appearing instead is a second press. Mitigate by making the
  panel's own "Done" the unconditional close, and by only interposing it once
  per session (a ref), so a second Exit always leaves.
- **Focus.** `useFocusOnArrival(allDone)` (`app/pack/[id]/page.tsx:414`) moves
  focus to the heading. Driving `allDone` from two sources means the hook can
  fire on a render where the heading is the paused one; harmless, but worth a
  test.
- **Keyboard shortcuts.** The `if (allDone) return;` guard at
  `app/pack/[id]/page.tsx:424` is what stops Space flipping an invisible card.
  Whatever forces the summary must force that guard with it.
- **The Pro offer rides along.** `offer && deck.done > 0` sits directly below
  (`app/pack/[id]/page.tsx:513`). Showing a price to someone who just quit
  ten cards in is worse than showing it to someone who finished. Gate `offer`
  on the real `allDone` and let only `nextSteps` through on the paused path.

### Collision check

None. Batch B owns `lib/push-*.ts`, `app/api/push/**`, the `push` handler in
`public/sw.js`, and the send half of `app/api/cron/reminders/route.ts` — none of
which exist in the tree yet — plus anything reading `packs.source_text` (also
not in the tree yet). This change touches `app/pack/[id]/page.tsx` and the
dictionaries only.

---

## N2 — There is no resume; a half-done pack re-deals from card 1

### What the code does

`app/pack/[id]/page.tsx:1218`:

```ts
const studyPairs = pairsOf(studyableCards(packRow));
```

`cardProgress` is not an argument. `studyableCards` filters out cards edited to
blank and returns everything else in index order. This array feeds:

- the `?study=1` deep link (`app/pack/[id]/page.tsx:1524-1536`),
- the "Study" button (`:2440`),
- "Recall" (`:2445`),
- and the home's at-risk-streak CTA, which is also `?study=1` (`app/signed-in-home.tsx:660`).

So every entrance to the deck is the same entrance: card 1 of 25, forever.

Meanwhile the unrated cards are invisible on every return surface:

- The smart action bar only exists when there is due or hard work:
  `app/pack/[id]/page.tsx:2631` `{!editMode && (dueCardPairs.length > 0 || hardCardPairs.length > 0) && (`
- `dueCards` goes through `isDue` (`lib/review-queue.ts:82-85`), whose docblock
  is explicit: "No date is not due." A card with no `card_progress` row has no
  `next_review`, so it is not due and never will be.
- `hardCardPairs` requires a prior Hard rating.
- The dashboard's per-pack badge is the same `dueByPack` set (`app/dashboard/page.tsx:1230-1234`).

The only place in the entire app that names them is a stat row far below the
study guide and the whole deck:

- `app/pack/[id]/page.tsx:3200` `{ label: t("pack.unseen"), count: unseenCount, color: S.muted }` — rendered in muted grey, no button attached.

The function that would fix this already exists and is already imported:
`unseenCards(pack, progress)` (`lib/review-queue.ts:424-440`) returns
`QueuedCard[]` carrying `cardIndex` — exactly the shape `pairsOf` consumes. It
has one caller, and it is not a study surface: `app/pack/[id]/page.tsx:1754`,
feeding the study-plan prompt.

### Why the schema does not stop this

`app/signed-in-home.tsx:106-119` explains why the home deliberately does not say
"Continue studying": "Nothing in this schema records when a student last opened
a pack: `packs` carries `created_at` and no other date, and `card_progress`
carries `next_review` and no timestamp of the rating that set it."

That is true and it is the right call for a *last-opened* claim. It does not
apply here. "Which cards have I never rated" is answerable from `card_progress`
coverage alone — a row exists or it does not — and the page has already read
every row it needs.

### The change

In `app/pack/[id]/page.tsx`, order the deck unrated-first:

```ts
const unrated = pairsOf(unseenCards(packRow, cardProgress));
const seen = studyPairs.filter((p) => !unrated.some((u) => u.idx === p.idx));
const studyOrder = [...unrated, ...seen];
```

Deal `studyOrder` to `StudyMode` instead of `studyPairs` (the `?study=1` path
and the Study button; leave Recall alone — recall is deliberately the whole
deck). Add a second entry to the smart action bar when `unrated.length > 0`,
labelled with the count, that opens the same overlay over `unrated` only — the
same shape as the existing due and weak-spots buttons at `:2633` and `:2641`.

No migration. No new read. `cardProgress` is already in scope at line 1218.

### What could go wrong

- **Index remapping.** The overlays address cards by session index and translate
  through `studyPairs[sessionIdx].idx` (`app/pack/[id]/page.tsx:2308`). Reordering
  is safe only because every consumer goes through `.idx`; `remapProgress`
  (`:2307`) must be handed the reordered array too, or the "last rated" pill
  under each card will point at the wrong row.
- **A student who wants to revise from the top.** Reordering silently changes
  what "Study" means for someone who has been using it as a linear read.
  Mitigate by leaving the "Study" button as the full ordered deck and putting the
  reorder only behind `?study=1` and the new unrated button — the two entrances
  that exist to make progress, not to browse.
- **A 25-card pack rated once will now open on card 2.** That is the intent, but
  it will read as "it lost my place" to anyone who expected card 1. The button
  label carrying the count ("15 not studied yet") is what makes it legible.

### Collision check

None with batch B. Worth flagging to whoever owns quiz/tutor grounding that
`unseenCards` gains a second caller, but the function is pure and unchanged.

---

## N3 — 25 cards is the longest deck the app deals, and it is the first one

### What the code does

- `app/api/generate/route.ts:104` `const target = firstPack ? PLAN_CARDS.pro : cardTarget(plan);`
- `lib/plan.ts:78` `PLAN_CARDS = { free: 10, pro: 25, max: Infinity }`

A brand-new free account's first pack is built at Pro size. Every pack after it
is 10. So the single deck a first-time student is handed is 2.5× every
subsequent deck, and 25 rating decisions is the *minimum* to reach the summary
described in N1.

For comparison, the daily review the app itself designed caps new material at 20
per session (`lib/review-queue.ts:14`, `NEW_CARDS_PER_SESSION = 20`) — and that
is a queue for an established student with a streak, not somebody's first
three minutes.

### What finishing feels like, if they get there

`pack.sessionComplete` "Session complete" → `pack.reviewedAll` "You reviewed all
{total} cards. Here's how it went:" → three tally rows → `pack.focusNext`:

> "{count} cards to focus on next — spaced repetition will resurface them when they're due."

That is the only forward-looking sentence a completing student reads on the pack
path, and it names no day, no number of days, and uses the phrase "spaced
repetition" as if it were a feature the reader had asked for. There is no
streak, no XP, no number that visibly went up — `incrementReviewedToday` and
`logStudySession` both fire (`app/pack/[id]/page.tsx:1600-1605`) and neither is
shown anywhere on this screen. The counters they feed live on `/` and
`/dashboard`, which this student has not seen (N4).

### The change

Do not change the generator — 25 cards is a genuinely better first pack and it
is the product's best demo. Change what a session is. Deal the first-ever
session in a chunk: `?study=1` opens over the first 10 of the reordered deck
(N2), the summary fires at 10, and the summary's "Study again" button deals the
next 10. `markFirstSessionDone()` / `firstSessionDone()` in `lib/install-boot.ts`
already exists as a browser-local first-session flag and can gate the chunking
without a column.

### What could go wrong

- **"Where did my other 15 cards go?"** The summary must say what it did:
  "10 of 25 — next 10?" rather than an unqualified "Session complete", or the
  chunk reads as a truncated pack.
- **`lib/install-boot.ts` is shared.** `markFirstSessionDone()` is called from
  both `app/pack/[id]/page.tsx:1609` and `components/ReviewSession.tsx:207` and
  currently gates the install banner. Reading it for a second purpose is fine;
  writing it earlier is not — do not move the call site.
- This is the most speculative of the six. If only one thing ships, ship N1.

---

## N4 — The day-2 reason exists, and the first session never visits the screen it is on

### The path, in code

1. Sign up → `lib/safe-path.ts:98` `if (!redirect) return "/onboarding";`
2. Onboarding step 2 → `app/onboarding/page.tsx:388` `router.push("/upload");`
3. Upload generates inline — no navigation. The green banner's primary button is
   `app/upload/page.tsx:1531-1533`, `<Link href={`/pack/${packId}?study=1`}>{t("pack.startStudying")}</Link>`, with `upload.takeQuiz` beside it (`:1537`).
4. The session ends (or is abandoned) → `onExit` → the pack page.

`/` is never rendered. It is `SignedInHome`, mounted from
`app/landing-page.tsx:496`, and it is the only screen carrying the day-2 story:

- `app/signed-in-home.tsx:613-620` — the hero, `home.dueHeading`: "{count} cards ready for review"
- `app/signed-in-home.tsx:273-279` — `dueCount` from `buildReviewQueue(...)`, which includes up to 20 never-seen cards, so it is non-zero on day 2 even for a student who rated nothing
- `home.aheadStreakSub`: "Nothing due right now. Come back tomorrow — or get ahead with a new pack." — the app's clearest statement that tomorrow is different, on a screen this student has not seen.

So the machine that creates a reason to return works. It is just installed
behind a door the first session never opens.

### The literal answer to "what does the app ask them to do next"

Not "nothing" — it asks them to **start studying**, and that is the right ask.
What it never does is tell them what studying buys them tomorrow. The exam-date
field sits beside those buttons (`app/upload/page.tsx:1554-1587`) under
`upload.examPrompt` — "Studying for an exam? Add the date for a countdown and a
study plan." A countdown and a plan, not a reason to open the app tomorrow.

### The change

Make the pack-page summary's "Done" button land on `/` rather than closing to
the pack page, for a student whose account has one pack. Two lines: the summary
already has `nextSteps` in scope and the page already knows `packsCount` is not
available — use `firstSessionDone()` from `lib/install-boot.ts`, or simply route
`Done` to `/` unconditionally from the *paused* panel introduced in N1 and leave
the completed panel as it is.

### What could go wrong

- A student who wanted to stay on the pack now gets bounced to the home. Keep
  "Study again" exactly where it is, and label the button "Done — see today's
  plan" so the navigation is announced.
- `/` does a full client load (`app/landing-page.tsx:34`, `ssr: false`) and shows
  a spinner. Leaving a finished session for a spinner is a worse last impression
  than the pack page. Worth measuring before shipping; N1 is the safer half.

---

## N5 — `/review`'s summary never names a return day

### What the code does

`components/ReviewSession.tsx:346-400` is the completion panel for `/review`,
`/weak-spots` and every session outside the pack page. It renders, in order:

- an icon, `completionTitle` — `review.complete` "Daily review complete"
- `completionSubtitle` — `review.completeSub` "You reviewed {rated} cards and locked in {easy}."
- the streak line, `review.streakSafe` or `review.dayNotSaved` (`:379-383`)
- two tiles: `review.reviewed`, `review.mastered`
- one button: `review.backToDashboardArrow`

There is no `nextSteps` prop on this component and no next-review statement in
it. `nextReview()` (`lib/next-review.ts:46`) has exactly one caller in the
repository — `app/pack/[id]/page.tsx:2278` — which I confirmed by grep across
`app`, `lib` and `components`.

This matters for the *second* session, not the first: a student who does come
back lands on `/review` (the home's primary CTA, `app/signed-in-home.tsx:641`),
finishes, and is told nothing about a third session either. Whatever keeps them
past day 2 has to be built here.

### The change

Accumulate the `nextReview` days the session itself writes. `gradeCard` already
returns one per rating at `components/ReviewSession.tsx:212` and it is already
destructured. Collect them in a ref, take the minimum with its count, and render
one line above the tiles using the existing `pack.nextReviewCards` key. No new
read, no new prop threading from the page, no reliance on the pre-session
`card_progress` snapshot the page holds.

### What could go wrong

- The minimum across packs is a cross-pack claim; `pack.nextReviewCards` is
  worded neutrally enough ("Next review: {date} ({count} cards)") that it
  survives, but the count must be the number of cards scheduled for *that day*,
  not the session total, or the sentence is wrong.
- `components/ReviewSession.tsx` is shared by `/review` and `/weak-spots`. The
  weak-spots summary already overrides `completionSubtitle`; a next-review line
  is correct on both, but check `app/weak-spots` before assuming it.

### Collision check

**Possible collision with batch B.** Web push's natural home is exactly this
panel ("turn on a reminder for Thursday"). The line itself does not collide —
it is a sentence computed from data already in hand — but do not add a
permission prompt or a subscribe button here; that surface belongs to the push
owner. Ship the sentence, leave the button.

---

## N6 — The first success screen announces the downgrade

### What the code does

`app/upload/page.tsx:1511-1516`, inside the green "Your study pack is ready"
banner:

```tsx
{isFirstFreePack
  ? t("upload.firstPackWasPro", { count: PLAN_CARDS.free })
  : t("upload.proWouldMake", { count: PLAN_CARDS.pro })}
```

`upload.firstPackWasPro` (`lib/i18n/dictionaries/en.ts:511`):

> "That was your first pack, built at full Pro size. Free packs after it make {count} cards."

With `count` = 10.

### Why this is a return problem, not a pricing one

The assignment is right that the paywall is not the bottleneck — only 12
accounts ever saw the offer. But this string is not the offer; it is on the
first screen of first success, and what it tells a student who has not yet
studied a single card is *the next time you do this, you get 60% less*. The
comment above it in the dictionary defends it as honesty, and it is honest. It
is also the app's answer to "should I come back and make another pack", given
before the student has any evidence the first one was worth making.

The upgrade offer then appears a second time inside the session summary
(`app/pack/[id]/page.tsx:513`, `offersUpgrade` from `app/upload/page.tsx:483`),
so a student who finishes their first 25 cards is shown a price twice in about
four minutes.

### The change

Move the sentence. It is true and it should stay in the product — put it on the
*second* pack's ready banner, where "Free packs make 10" is a fact the student
is currently living rather than a warning about a future they have not chosen.
On the first pack, use the space for the return statement instead: the deck's
size and the fact that it comes back. One conditional, no new keys beyond
re-pointing `isFirstFreePack`.

### What could go wrong

- **Reads as a bait-and-switch if it is moved too far.** The student who gets 25
  and then 10 with no explanation will feel cheated; the fix is to move the
  sentence one pack later, not to delete it.
- `tests/i18n.test.ts` holds placeholder parity; `firstPackWasPro` keeps its
  `{count}` either way, so the suite is unaffected.
- Whoever owns pricing copy in another wave may be editing the same block.
  Check before touching `app/upload/page.tsx:1500-1520`.

---

## N7 — The completion screen promises a date the database may not hold

### What the code does

`app/pack/[id]/page.tsx:1584-1596`:

```ts
const { error, created } = await saveCardRating(supabase, {
  userId, packId: pack.id, cardIndex, ease, reviewCount, nextReview,
});
if (error) setWriteError(t("pack.progressNotSaved"));
else void trackFirstStudy(supabase, userId, created);

setCardProgress((prev) => {
  const filtered = prev.filter((p) => p.card_index !== cardIndex);
  return [...filtered, { card_index: cardIndex, ease, review_count: reviewCount, next_review: nextReview }];
});
```

The local update is unconditional — deliberately, and the comment at `:1574`
defends it well ("interrupting a study session over a failed write would be
worse than a stale count"). But `SessionNextSteps` reads that same local array:
`next={nextReview(cardProgress, today)}` (`app/pack/[id]/page.tsx:2278`).

So on a session where every write failed, the student sees, in one frame:

- a red banner at `z-[60]`: `pack.progressNotSaved` — "That rating didn't save, so it may not stick after a reload. Check your connection."
- and, inside the summary: "Next review: Thursday (25 cards)", plus a Google
  Calendar link that will fire on Thursday and open `/pack/{id}?study=1` — which,
  per N2, deals all 25 cards from index 0 regardless.

That is the app writing a calendar entry for a session it knows it did not save.
This is the honest answer to "where does the code silently fail a first-time
user": not in extraction, not in generation, not at a timeout — all of those are
covered with translated copy and quota refunds (see the closing note) — but here,
where two true statements are drawn on the same screen and only one of them can
be acted on.

### The change

`SessionNextSteps` already takes everything it needs as props. Add one:
`degraded: boolean` (the page's existing `writeError !== null`). When set,
suppress the calendar links and replace `pack.nextReviewCards` with a line that
says the schedule could not be saved and offers a retry. The page already holds
`writeError` in scope at the `nextSteps` construction site (`:2273`).

### What could go wrong

- **Over-suppression.** `writeError` is sticky for the session — one failed
  write out of 25 would hide the date for a session that mostly landed. Track
  whether the *most recent* write failed, or count failures, rather than reusing
  the banner's boolean directly.
- Removing the calendar link removes the one reminder channel that works today
  (email bounces on domain reputation; push is batch B and not in the tree).
  Prefer degrading the wording and keeping the link over dropping the link,
  unless every write in the session failed.

---

## Closing notes

**On question 5 (silent failures), the honest verdict.** I went looking for the
usual first-session graveyard and did not find it. The picker caps sit below the
platform's 4.5MB edge limit (`lib/upload-limits.ts`, `lib/vision-limits.ts`);
oversized PDFs, unreadable scans, unreadable photos, unsupported formats and
provider outages each return a distinct code with a translated sentence and a
rate-limit refund (`app/api/extract-pdf/route.ts:46,76,98,111`,
`app/api/extract-image/route.ts:51,61,103,116`, mapped through `CODE_KEYS` at
`lib/api-response.ts:115-161`); the streaming read is stall-bounded
(`readWithStallDeadline`, `app/upload/page.tsx:816-820`); an empty generation
refunds the pack and says so (`:838-848`); a failed save shows a retry
(`upload.notSavedTitle`/`notSavedBody`); truncation is announced rather than
hidden (`upload.noticeTruncated`); a failed rating raises a banner. The
first-session error surface is in better shape than most shipped products. The
losses are N1 and N7 — the app failing to *say* things, not failing to *do*
them.

**Batch B collision boundaries, checked against the tree.** Neither `lib/push-*.ts`,
`app/api/push/**`, a `push` event handler in `public/sw.js`, nor any reference to
`packs.source_text` exists on `main` right now. Nothing in N1–N4, N6 or N7
touches those paths. The one place to coordinate is N5: `components/ReviewSession.tsx`'s
completion panel is the natural home for a push opt-in, so ship the sentence and
leave the button to the push owner.

**No owner actions required.** Nothing above needs a migration, a column, an
environment variable, or a working outbound email. `lib/daily.ts`'s browser-local
day counters and `lib/install-boot.ts`'s first-session flag are the existing
precedents for holding per-student state without a schema change, and N3 is the
only finding that would use one.
