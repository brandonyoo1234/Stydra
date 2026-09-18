# Wave 3 audit — distribution

One question: **what would make a user bring another user, and what would make a
stranger find this app without paying for an advert?** Not marketing. Only what
the software itself does that produces another visitor.

Ground truth taken as given, not re-derived: 99 accounts, 37 ever built a pack,
25 of those built exactly one and never came back, zero paying customers, paid
acquisition dead at ~$50/signup. Read-only audit — nothing in this repo was
changed to write it.

## Executive summary

1. **G1 — `/try` is the highest-traffic anonymous screen in the app and has zero
   distribution.** The visitor who just watched their notes become six cards
   gets exactly one control, a signup link (`app/try/page.tsx:2226-2233`). The
   moment of maximum impressiveness produces no link, no copy, no share sheet.
2. **G2 — the invite loop does not close: it shows a stranger no cards and sends
   them to the *log-in* form.** `t("invite.signInToJoin")` →
   `signInHref(...)` (`app/invite/[token]/page.tsx:161`, `:328`) for a person
   who by definition has no account. `/share` fixed this exact bug; `/invite`
   never got the fix.
3. **G3 — the sender is paid nothing, ever.** No `?ref=`, no `referred_by`, no
   roster, no count, anywhere in the repo. A receiver *forks* the pack
   (`SharePackView.tsx:265-318`), so no share link ever accrues a single visible
   signal back to the person who sent it.
4. **G4 — share-sourced signups are invisible to the funnel, so this loop will
   read as "not working" even when it works.** Both signup paths on the share
   page are untagged (`SharePackView.tsx:162-163`, `:341`) and
   `lib/attribution.ts:131` records nothing for an untagged landing.
5. **G5 — the share page's only re-share control is a clipboard button.** No
   `navigator.share` (`SharePackView.tsx:327-329`), on an audience that is
   77% Instagram-Reels mobile. The pack screen has the sheet; the share page,
   the one screen a new person actually lands on, does not.
6. **G6 — the one page type worth investing in is the use-case intent page**
   (`/pdf-to-flashcards` and siblings), and the investment is SEO-PLAN item 6:
   put the working demo *on* the page instead of linking away to it.
7. Verdict on the share loop: it technically closes, but only through
   signup → Save → own a fork → `SharePromptCard`. Every cheaper path out is
   missing.
8. Verdict on the invite loop: it does not close. It is a collaboration feature
   behind a users-icon toggle (`app/pack/[id]/page.tsx:2530`), not a growth loop.
9. Nothing here needs a migration, an env var or a dashboard except where said
   so explicitly — G1 and G5 need neither.
10. **Implement G1 first.** It is ~20 lines, in a file no one else owns this
    hour, using functions already imported at `app/try/page.tsx:64-65`.

### Collision notes (Wave 2 is live in this repo right now)

Another engineer owns `app/library/**`, `app/sitemap.ts` and the share page's
**metadata** this hour. Of the six findings:

- G1 touches `app/try/page.tsx` only — **no collision**.
- G2 touches `app/invite/[token]/page.tsx` and `lib/i18n/dictionaries/*` — **no
  collision**.
- G4 and G5 touch `app/share/[share_id]/SharePackView.tsx` — the **client**
  component. The in-flight work is `page.tsx`'s `generateMetadata`. Different
  files, but they are siblings in one directory: **coordinate before landing**,
  and do not touch `app/share/[share_id]/page.tsx` at all.
- G6 adds a component to existing use-case pages. It would want a sitemap entry
  only if it created new routes — **it must not**, precisely to stay off
  `app/sitemap.ts` this hour.
- G3 is the only finding that needs schema and is therefore explicitly *not* the
  recommendation.

---

## G1 — `/try` gives an anonymous visitor nothing to send

**The question this answers: #5 (is `/try`'s output shareable?) and #6 (the
highest-leverage change needing no owner action).**

### Evidence

`/try` is the single highest-volume anonymous surface in the product. It is the
primary CTA from the homepage, from all nine locale homepages
(`components/LocalizedLanding.tsx`), from every use-case page
(`components/UseCasePage.tsx`), from every `/vs/*` page, from the share page's
signed-out CTA (`SharePackView.tsx:37`), and it is where the last ad set was
pointed. It is the one screen where a stranger sees the product actually work
before being asked for anything.

What that visitor can do when the cards appear:

```
app/try/page.tsx:2226-2233
  ) : (
    <Link
      href={carry(signupPath("/claim"))}
      className="btn-glow w-full sm:w-auto px-5 py-3 text-sm"
    >
      {t("growth.try.saveCta")}
    </Link>
  )}
```

That is the whole control set. One link, to a signup form.

A copy-cards button *does* exist — `copyCards()` at `app/try/page.tsx:918-921`,
which runs `flashcardsAsText(title, cards)` from `lib/pack-shape.ts:273-276`
through `copyText`. But it is rendered **only** in the `carryBlocked` branch
(`app/try/page.tsx:2196-2225`), i.e. only for the visitor whose browser refused
`localStorage`. The ordinary visitor — the overwhelming majority — never sees
it. The second button on the panel, "Try other notes"
(`app/try/page.tsx:2249-2285`), is `accountId`-gated and therefore invisible to
exactly the person this section is about.

There is no `navigator.share` anywhere in `app/try/page.tsx`. There is no share
link, no export, no permalink. The cards evaporate unless the visitor signs up.

### The concrete change

On the result panel, next to the existing save link, add one control that sends
the cards out of the browser:

```tsx
async function shareCards() {
  const name = title || t("upload.untitledPack");
  const text = flashcardsAsText(name, cards);
  const url = "https://stydra.xyz/try?utm_source=demo_share&utm_medium=cards";
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title: name, text, url });
      return;
    } catch {
      // A dismissed sheet is a cancel, not a failure — fall through to copy
      // only when the sheet was never available.
    }
  }
  reportCopy(copyTimer, setCopied, (await copyText(`${text}\n\n${url}`)) ? "ok" : "failed");
}
```

Everything it needs is already imported at `app/try/page.tsx:64-65`
(`flashcardsAsText`, `copyText`, `reportCopy`, `CopyState`) and the copy state
(`copied`, `copyTimer`) already exists for the `carryBlocked` branch. The new
strings go in `lib/i18n/dictionaries/en.ts` under `growth.try` and then in all
ten locales — `Dictionary = typeof en` makes that a typecheck failure, not a
silent gap, and `npm test` checks placeholder parity.

**Deliberately no new funnel event.** `db/funnel-events.sql:48` is a
`check (event in (...))` constraint and its own comment at line 112 says "if you
add an event name, all three change" — a new name is a SQL migration, which is
an owner action, which this recommendation is defined to avoid. Measurement
comes free from the other end instead: the `utm_source=demo_share` on the URL is
parsed by `lib/attribution.ts` on the landing visit, so a returning click is
attributable without touching the constraint.

### What could go wrong

- **`navigator.share` throws `AbortError` when the user dismisses the sheet.**
  A naive `catch` that falls through to the clipboard would silently copy after
  a deliberate cancel. The branch above returns on *availability*, not on
  success — dismissal must be a no-op.
- **`navigator.share` requires a transient user activation and a secure
  context.** It will be absent on `http://localhost` in some browsers and on
  desktop Firefox. The clipboard fallback covers both; do not feature-detect on
  user agent.
- **`share` with both `text` and `url` is concatenated by some targets and
  truncated by others.** Six cards is a few hundred characters; it survives.
  A 50-card pack would not — but `/try` returns six cards only, which is exactly
  what makes this safe here and unsafe to copy wholesale onto `/pack/[id]`.
- **It sends content, not a link to the product.** The recipient gets the cards
  as text and a URL; only the URL brings them. That is still infinitely more
  than today's zero, but it is a weaker loop than a real shareable demo pack —
  which is a build (persisting an anonymous pack behind a token) and therefore
  not this change.

---

## G2 — the invite page hides the goods and sends strangers to the login form

**The question this answers: #3 (the invite system) and half of #1.**

### Evidence

The invite API deliberately withholds the cards:

```
app/api/invite/[token]/route.ts:252
  // The count, not the cards — and now the count without them.
```

`GET` returns `{ packId, title, cardCount, standing }`. The page therefore
renders a title, a number and a four-item perks panel
(`app/invite/[token]/page.tsx:276-296`) — `invite.perkAccess`,
`perkProgress`, `perkQuiz`, `perkSync` — and **not one flashcard**. A stranger
who was sent this link by a classmate is shown a feature list and a wall.

Then the button:

```
app/invite/[token]/page.tsx:324-333
  : !signedIn
    ? t("invite.signInToJoin")
```

`invite.signInToJoin` is literally `"Sign in to join"`
(`lib/i18n/dictionaries/en.ts:725-750`), and it does what it says:

```
app/invite/[token]/page.tsx:153-161
  async function joinPack() {
    if (!signedIn) {
      router.push(signInHref(`/invite/${encodeURIComponent(token)}`));
```

A person who has never heard of Stydra is asked to **sign in**. The share page
knows better — `SharePackView.tsx:139-147` documents the distinction and uses
`signupPath` for the signed-out reader and `signInHref` only for the returning
one. The invite page never received that fix.

It is also close to unreachable. The only entry point is a users-icon toggle on
the owner's own pack screen (`app/pack/[id]/page.tsx:2530-2565`), whose panel is
gated `isOwner && showInvite && !editMode` (`:2750`) and whose generate button
sits at `:2852-2855`. Nothing surfaces it, nothing prompts it, nothing mentions
it in onboarding.

**Verdict: this is a collaboration feature nobody can find, not a growth loop.**
Its one genuine growth asset is the thing `/share` lacks — joining creates a
`pack_members` row, which is what feeds `t("pack.membersStudying", { count })`
at `app/pack/[id]/page.tsx:2538`, the only "N people are studying this" signal
in the product.

### The concrete change

Three edits, all in files no one else owns this hour:

1. `app/invite/[token]/page.tsx:161` — `signInHref` → `signupPath` when
   `signedIn === false`, matching `SharePackView.tsx:155-163`. Keep
   `signInHref` on an explicit "already have an account?" secondary link.
2. `lib/i18n/dictionaries/en.ts` — `invite.signInToJoin` becomes a join-and-
   create label ("Join free — no card"), across all ten locales.
3. `app/api/invite/[token]/route.ts:252` — return the first three cards
   alongside the count, and render them in place of the perks panel. The perks
   list is a promise; three real cards from *their* exam are proof. The service
   role already has the rows in hand.

### What could go wrong

- **Returning users.** A member or the owner clicking their own invite link must
  still land on the pack. The `standing` branch at `:328-333` already handles
  that; only the `!signedIn` arm changes.
- **Showing cards changes what an invite link leaks.** Today a leaked invite
  token exposes a title and a number; with cards it exposes content. That is
  already true of `/share` links by design, but invite tokens are owner-scoped
  and expiring, so the blast radius is smaller, not larger. Cap at three cards
  so a leaked token is not a full copy.
- **`robots.ts` deliberately allows `/invite` to be fetched** so previews
  render, with `index:false` on the page. Adding card text does not change that,
  but do not remove the `index:false` — a student's exam material is not this
  site's page to index.

---

## G3 — the sender gets nothing, and the receiver forks instead of joining

**The question this answers: #2 (is there a reason to send a link at all?).**

### Evidence

The brief's own framing is right: study is social in exactly one way that
matters — a pack made for a shared exam. The product does not use it.

What the sender gets today, enumerated honestly:

- **No referral attribution of any kind.** A repo-wide grep for `?ref=`,
  `"ref"` and `referred_by` returns nothing. `CAMPAIGN_PARAMS` in
  `lib/attribution.ts:60-68` is `utm_*` plus `fbclid` and nothing else. The
  MILLION-PLAN line "Referral: `?ref=` attribution first; reward later" has not
  been built.
- **No roster on a share link.** `runSavePack` (`SharePackView.tsx:265-318`)
  inserts a **brand-new `packs` row** — a fork — and pushes the receiver to
  `/pack/${data.id}`. The sender's pack is untouched. Nothing is written that
  the sender could ever see.
- **The one social signal in the app belongs to the other loop.**
  `t("pack.membersStudying", { count })` (`app/pack/[id]/page.tsx:2538`) counts
  `pack_members`, which only the buried invite path writes. Share links can
  never increment it.

So: the sender helps a friend and receives silence. The only reason to send a
link is altruism, which is a real motive among classmates but is not a loop —
nothing compounds, and nothing tells the sender it worked.

### The concrete change

The honest smallest version, in order:

1. **Count the opens.** `readSharedPack` already runs server-side per view; a
   counter on the share row, surfaced on the owner's pack screen as "N
   classmates opened this", converts silence into feedback. This is the cheapest
   real reward and needs no new taxonomy on the funnel side.
2. **Then `?ref=`.** Add `ref` to `CAMPAIGN_PARAMS` (`lib/attribution.ts:60-68`)
   and mint share URLs carrying the owner's id, so a signup can name the person
   who caused it.
3. **Then, and only then, a reward.**

### What could go wrong

- **This one needs owner action, which is why it is not the recommendation.**
  A counter is a column; `referred_by` is a column. Both are migrations. Step 1
  is the smallest possible one, but it is not zero.
- **A view counter on a share link is trivially inflatable** by the owner
  reloading their own page. Dedupe server-side or the number becomes a lie the
  owner tells themselves.
- **`?ref=` carrying a raw user id is a privacy surface.** Use an opaque
  per-user token, not the `auth.users` uuid.
- **Rewarding referrals with product credit at zero revenue is a discount on
  nothing.** Do not build the reward before there is a price anyone pays.

---

## G4 — the share loop's signups are untagged, so the loop will read as dead

**The question this answers: #1 (does the receiver ever become a sender?), and
why the existing data cannot tell you.**

### Evidence

One exit from the share page is tagged:

```
app/share/[share_id]/SharePackView.tsx:37
const SIGNED_OUT_CTA = "/try?utm_source=share&utm_medium=pack";
```

Every other exit is not:

```
app/share/[share_id]/SharePackView.tsx:161-163
const backHere = `/share/${encodeURIComponent(share_id)}`;
const signUpHref = signupPath(backHere);
const logInHref  = signInHref(backHere);
```

`signUpHref` is what the nav button uses (`:341-343`,
`t("share.signUpFree")`) and what the signed-out panel uses (`:437-445`,
`share.createFreeAccount` / `share.logIn`). The nav logo goes to bare `/try`
(`:336`), also untagged.

And an untagged landing records nothing at all:

```
lib/attribution.ts:131
// Nothing tagged, nothing recorded
```

`firstTouch()` (`lib/attribution.ts:262-292`) reads `window.location.search`
and stores nothing when no campaign param is present.

The consequence is specific and expensive: the receiver who is *most* convinced
— the one who clicks "Create free account" at the top of the page rather than
scrolling to the bottom CTA — is the one whose origin is erased. The share loop
will look worse in the funnel than it is, and the natural reaction to a loop
that "isn't working" is to stop investing in it.

**For the record, the loop does close** — but only along one path: signed-out
receiver → signup → `runSavePack` → owns a fork at `/pack/[newId]` with no
`shareUrl` → `SharePromptCard` fires
(`app/pack/[id]/page.tsx:2692-2694`, `components/SharePromptCard.tsx`, copy at
`lib/i18n/dictionaries/en.ts:1585`: *"Studying with classmates? Send them this
pack — free to open."*). That is a receiver becoming a sender, and it is real.
It costs a full signup, and it is the only path.

### The concrete change

Tag the three untagged exits. `backHere` becomes
`` `/share/${encodeURIComponent(share_id)}?utm_source=share&utm_medium=pack_signup` ``
before it is handed to `signupPath`/`signInHref`, and the nav logo's `/try`
takes the same query as `SIGNED_OUT_CTA`. Roughly four lines in
`SharePackView.tsx`.

### What could go wrong

- **`backHere` is a redirect destination, not just an analytics string.** It is
  encoded into the auth query and pushed back to after sign-in. Appending a
  query must happen *before* `signupPath` encodes it, and the existing encoding
  discipline at `:155-163` (about `#` and `..` in the segment) must survive the
  edit. Get this wrong and the returning reader lands on the wrong pack.
- **Directory collision.** This is the share page's **client** component; the
  in-flight Wave 2 work is the **server** component's metadata. Different files,
  same folder — say so in the PR and do not touch `page.tsx`.
- **More tagged visits change the denominator of every existing UTM report.**
  Anything comparing `utm_source=share` before and after this lands is comparing
  two different definitions.

---

## G5 — the share page cannot re-share itself on a phone

### Evidence

```
app/share/[share_id]/SharePackView.tsx:327-329
async function copyLink() {
  reportCopy(copyTimer, setCopied, (await copyText(window.location.href)) ? "ok" : "failed");
}
```

Clipboard only. No `navigator.share`. The pack screen has the sheet —
`sharePack()` at `app/pack/[id]/page.tsx:1908+` uses `navigator.share` with a
clipboard fallback — so the capability exists in the codebase and simply was not
brought to the one screen a new person actually lands on.

"Copy link" is a desktop gesture. This audience is mobile-first (the campaign
data put 77% of delivery in Instagram Reels), and in a mobile webview a copied
URL has to be pasted into an app the reader then has to switch to. The native
sheet is one tap to the group chat.

The cards themselves *do* render for a signed-out reader
(`SharePackView.tsx:469-472`), which is the thing that makes the page worth
forwarding at all. The closing CTA (`:476-497`) reads
*"Turn your own notes into a pack like this"* /
*"Make my own pack — free"* — good copy pointed at `SIGNED_OUT_CTA`. The gap is
purely the forwarding gesture.

### The concrete change

Lift the `navigator.share`-with-clipboard-fallback pattern from
`app/pack/[id]/page.tsx:1908+` into `copyLink`, sharing
`{ title: packTitle, url: window.location.href }`. Same `AbortError` discipline
as G1: a dismissed sheet is a cancel, not a fallback trigger.

### What could go wrong

- Same `navigator.share` caveats as G1 (secure context, user activation,
  desktop Firefox).
- **The existing `copied` state is user-visible feedback** (`pack.copied` /
  `pack.copyFailed`). If the sheet path returns without setting it, the button
  appears to do nothing on a cancel. Leave the label unchanged on the sheet
  path.
- Same directory-collision note as G4.

---

## G6 — the one page type worth investing in is the use-case intent page

**The question this answers: #4 (what a stranger lands on from a search
engine).**

### Evidence, judged honestly for thinness

There are four public page types. Three of them are not the answer:

- **The nine locale homepages** (`/es`, `/fr`, `/pt`, `/de`, `/hi`, `/zh`,
  `/ja`, `/ko`, `/si`) are one 727-line component,
  `components/LocalizedLanding.tsx`, behind nine two-line route files — see
  `app/es/page.tsx:23-25`. They are well built and correctly hreflang'd
  (`SEO-PLAN.md:36-52`), but they are **translations of a brand pitch**. They
  target no keyword. A stranger reaches them by searching "Stydra", which a
  stranger by definition does not do. Nine URLs, one query intent, and that
  intent is navigational.
- **`/vs/turbolearn`, `/vs/anki`, `/vs/solvely`** are genuinely good and
  genuinely researched (`lib/comparison.ts`, and the honest downgrades recorded
  at `SEO-PLAN.md:134-148`). They are also the lowest-volume query class on the
  site, and "anki alternative" is contested by domains with a decade of
  authority. Keep them; do not invest here.
- **`/library`** does not exist on `main` and is being built this hour by
  another engineer. Out of scope, and flagged.

The use-case pages are different in kind. `app/pdf-to-flashcards/page.tsx` is
92 lines feeding `components/UseCasePage.tsx` (468 lines) with roughly 800 words
of specific, checkable prose — three steps, seven named outputs, a "why", five
real FAQs. It is **not** a template shell, and the FAQ shown is the FAQ marked
up, which `SEO-PLAN.md:78-80` makes a rule. It targets a search string a
stranger with a problem actually types.

**That is the one page type worth investing in.** Not because more of them
should be minted — `SEO-PLAN.md:149-153` already notes the next two are blocked
— but because of what is missing from the ones that exist, which SEO-PLAN
identifies itself:

```
SEO-PLAN.md:158-161
6. A real interactive widget on each landing page. The strongest version of
   these pages is one that does the thing on the page rather than describing
   it and linking away. This is a build, not a copy change, and it is the
   single biggest quality lever left.
```

That is the same judgement `GROWTH-STRATEGY.md:27` reached from the other
direction when it rejected AI content farms in favour of *"interactive tool
pages (a real 'make flashcards from this' widget per page)"*. Two independent
state docs, one conclusion, unbuilt.

The compounding effect is the reason to rank it here rather than as SEO hygiene:
a use-case page that *runs* the demo is a page where a stranger reaches the G1
share control without ever leaving the landing page. G6 and G1 are the same
loop seen from two ends.

### The concrete change

Extract `/try`'s paste box and result panel into a component and mount it inside
`components/UseCasePage.tsx`, above the fold, with the page's own intent
pre-filled as placeholder copy (a PDF drop zone on `/pdf-to-flashcards`, a URL
box on `/youtube-to-notes`). Same generation path, same 500/day + 25/IP/hr caps
as `/try`, so no new abuse surface. Then the G1 share control renders there too.

**No new routes.** The existing use-case pages gain a component; nothing is
added to `PUBLIC_PAGES`, which keeps this entirely off `app/sitemap.ts` while
Wave 2 owns it.

### What could go wrong

- **This is the biggest build in this document.** It is ranked sixth on urgency
  and first on ceiling; do not start it before G1 and G2, which are hours.
- **Rule 1 of `SEO-PLAN.md:70-77` binds.** The demo returns a title and six
  flashcards. A page that mounts it must not promise a study guide or a quiz
  next to it — that is exactly the blocker recorded at `SEO-PLAN.md:149-153`,
  and it applies to the widget as much as to the button.
- **Seven registration points** (`SEO-PLAN.md:82-95`) are for new *pages*. This
  adds none, which is the point, but if anyone widens it to new routes mid-
  flight they inherit the whole table — and `app/sitemap.ts`, which is owned.
- **Generation cost on an uncrawled page is real.** Rate limits exist; verify
  they apply per-route and not only on `/try` before shipping.
