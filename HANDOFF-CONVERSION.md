# Handoff: what's waiting on you

**Updated 2026-09-18.**

This branch is live. It was [deployed with `npx vercel --prod`](#then-deploy) and
aliased to `https://stydra.xyz`, and every migration in `db/` but one has been
applied to the production database and verified against it — the last of those
on 2026-09-07. The one that has not is `db/public-profiles.sql`, added on
2026-09-18, and it is [step 1](#public-profiles) below. For what the branch contains, ask git rather than this file —
`git log --oneline main..HEAD` is the branch and `git diff --stat main..HEAD` is
what it touches. Those numbers used to be
written out here and were wrong within the week, which is worse than not saying:
a stale count reads as a measured one.

Every commit was landed against the same four gates: `npx tsc --noEmit` clean,
`npx eslint app components lib scripts tests` clean, `npm test` green, and
`npm run build` compiling every static page. The counts those last two print are
in [AGENTS.md](AGENTS.md), which is the file the gates are actually read from —
they are not repeated here, because a number written in two places is a number
that ends up disagreeing with itself.

## What's waiting on you

| # | What | Why now |
|---|---|---|
| **1** | [Deploy, then paste `db/public-profiles.sql`](#public-profiles) | Until it runs, any signed-in account can read every other student's billing portal link, plan and ad click id |

One paste, and in that order. Before it, the seven database steps that used to be
this list are gone. Every one of them
was pasted into the Supabase SQL editor and checked against production — the
last three on 2026-09-07 — and each is recorded further down under its own
**Done** heading, with the query that proved it and what that query answered.
`ANON_COOKIE_SECRET`, the one item here that was never a paste, went in on
2026-08-25 and was confirmed live the next day.

**What that heading covers, and what it doesn't.** This file is the database
and the environment: SQL to paste, secrets to set. Apart from step 1 those are
done, and that is the whole claim. It is not a claim that nothing anywhere is waiting on you —
[PRE-FLIGHT.md](PRE-FLIGHT.md) is the file for that, and what is live there
moves. Its Meta section carried two items for a while — ticking Meta's
Commercial Terms to attach the Stydra Page, without which no ad could publish,
and the OAuth sign-in for the ads MCP server, which blocked nothing. Both were
done on 2026-09-07, on the owner's explicit instruction to do them rather than
hand them over, and § 6 there now records what was accepted and what was
granted. Neither was ever written out here, on purpose, and the successors
won't be either. A list kept in two files is a list that ends up disagreeing
with itself, and the half that is wrong is always the copy nobody remembered to
update.

The last one to go was the `fbclid` scrub's *schedule*, and it went by being
made somebody else's job rather than by being done. It wanted `pg_cron`
switched on in the dashboard, which is a privilege the SQL editor's session is
not given — the only thing this document has ever asked for that could not be
pasted. It now runs from the daily cron the app already has, so there is nothing
to switch on; see [the fbclid section](#fbclid-retention) for what changed and
what to check if you ever want to move it back into the database.

Everything above it in this file that used to be here has been run:
`db/invite-owner.sql` and `db/friends-owner.sql` both went into production on
2026-08-24 and are recorded below as done.

Everything else has been run against production and checked there, including
the duplicate index on `pack_members`, which was dropped and the table confirmed
to be keyed exactly once, by `pack_members_pack_id_user_id_key`. See
[one row per member](#pack-members-unique) for what that was and why the file
that created it was wrong.

The rest of this document is the record rather than a to-do list: what each
migration was for, what it changed, and how it was checked. Kept rather than
deleted, because "why is there a `plan_subscription_id` column" is a question
somebody asks in six months, and because a migration that vanishes from this
file is one nobody can tell a fresh database to run.

**How the applied ones were verified.** `pack_invites` went from answering the
publishable key with rows — tokens and creator ids included — to answering it
with `[]`, which is the live leak closing. Each added column was checked with
`GET /rest/v1/<table>?select=<column>&limit=1`: 200 if it exists, 400 with
`42703` if it doesn't, paired both ways against a control column each time. The
two files with no REST-visible effect — `db/profiles-unique.sql` and
`db/one-row-per-key.sql` — are covered transitively: the SQL editor aborts a
script at its first error, and files pasted after them landed. Between all
eight, exactly one row was deleted: a duplicate `study_sessions` row.

Already done and verified before this: `db/anon-try.sql`, `ANON_IP_SALT`, and
`NEXT_PUBLIC_GOOGLE_AUTH_ENABLED`. The Lemon Squeezy 7-day trial was on this
list until 2026-08-24 and is now the opposite of a done item — see
[the trial switch stays off](#no-trial).
`db/language.sql` and `db/reminders.sql` predate this branch — they are on
`main` and their features were already live, so there was nothing to run for
those two when it started. `db/language.sql` has since been amended in part by
`db/language-unset.sql`, which is recorded below.
`db/funnel-events.sql`, `db/anon-try-cookie.sql`, `db/profile-attribution.sql`,
`db/profiles-plan-grant.sql`, `db/fbclid-retention.sql` and
`db/language-unset.sql` are the files added since, and all six have now been
applied. `db/public-profiles.sql` came after all of them and has not been: it is
step 1. That accounts for every file in `db/`,
which is the point: a migration nobody writes into this file is a migration
nobody runs, and the feature it belongs to
just quietly doesn't work. `tests/docs.test.ts` fails if a new one lands without
being named here.

One file sits outside that ordering on purpose. `db/pack-source-text.sql` is
optional, it is not a numbered step, and nothing is waiting on it: the code that
uses the column probes for it, finds it absent and behaves exactly as the app
behaves today. Run it when you like, or never — see
[the notes a pack was built from](#pack-source-text).

---

<a id="public-profiles"></a>

## 1. Stop students reading each other's billing links — `db/public-profiles.sql` 🔒

**Not yet applied.** Added 2026-09-18. Nothing in this section has been run
against production.

**What is open.** `profiles` carries a policy, "Public profiles are viewable by
authenticated users", that is `using (true)` — and `authenticated` holds SELECT
on every column, because [db/profiles-plan-grant.sql](db/profiles-plan-grant.sql)
narrowed UPDATE and left SELECT alone. Permissive policies are OR'd, so that
policy wins: any signed-in account, including one made a minute ago with a
throwaway address, can ask PostgREST with the publishable key every page ships
for every other account's `customer_portal_url`, `plan`,
`plan_subscription_id`, `signup_utm_*` and `signup_fbclid`. The portal link is
Lemon Squeezy's signed way into that subscriber's billing page, where a
subscription is cancelled; it is good for a day after each purchase or renewal.

**What it does.** Creates `public.public_profiles`, a view of exactly `id`,
`user_id`, `created_at`, `username` and `avatar_url`, readable by
`authenticated` and `service_role` and by nobody else, and drops the open
policy — in one transaction, view first. After it, `profiles` answers a browser
with that student's own row and nothing more, and the four places that draw
*other* students — the friends list, the friends search, the leaderboard and the
username check — read the view instead ([lib/profile.ts](lib/profile.ts):
`readProfiles`, `searchProfiles`, `isUsernameTaken`). `plan` is deliberately
not in the view. The file's header says why the view runs as its owner, which is
what Supabase's Security Advisor will now flag as a "security definer view";
that warning is expected and is the design, not a mistake to fix.

**Order: deploy first, then paste.** The code that reads the view is live-safe
without it — when PostgREST says `public_profiles` does not exist, it asks
`profiles` for the same columns, which is the read it made before. The reverse
is not safe. Paste this under a build from before the view and that build is
reading other students off `profiles`, which now shows it only its own row: the
friends list turns into "No username set", the leaderboard loses its names, and
the username check calls every name free. So: merge and let the deploy finish,
then paste.

**Before you paste.** Check no policy made in the dashboard looks another student
up through `profiles` — none in `db/` does, and one that did would now see only
the caller's row:

```
select tablename, policyname, qual, with_check
from pg_policies
where schemaname = 'public'
  and (qual ilike '%profiles%' or with_check ilike '%profiles%');
```

**How.** Open the Supabase SQL editor, paste the whole contents of
[db/public-profiles.sql](db/public-profiles.sql), and press Run. It should say
`Success. No rows returned`. Safe to run twice.

**What to check afterwards.** The two queries commented at the bottom of the
file: `pg_policies` for `profiles` should no longer list anything whose `qual` is
`true`, and the view's grants should be SELECT for `authenticated` and
`service_role` with no row for `anon`. Then the negative, which is the one that
proves it — signed in as a student, `GET /rest/v1/profiles?select=user_id,customer_portal_url`
must come back with one row, their own; `GET /rest/v1/public_profiles?select=user_id,plan`
must come back 400 with `42703`; and the same request without `plan` must list
everyone. Then use the app: `/friends` shows your friends' names, a search finds
someone, `/leaderboard` has names on it, and `/settings` still refuses a username
somebody else already has.

**Reversing it.** Put the policy back first, then drop the view — the exact two
statements are at the end of the file's header.

**Afterwards, in code.** Once this has run on every database the app ships
against, the fallback in `fromPublicProfiles` has nothing left to do: delete it
and `isMissingPublicProfiles` and let the reads go straight to the view. Until
then it is what makes the deploy-first order work.

**What keeps it right.** [tests/public-profiles.test.ts](tests/public-profiles.test.ts)
runs those reads against a recording stub and fails if any of them asks the
view for a column it does not have, if the fallback fires on anything but a
missing view, or if the column list in the `.sql` and the one in
`lib/profile.ts` stop being the same.

---

## What the branch is

Roughly, and in the order they landed:

- **The funnel itself** — the public `/try` demo, `/vs/turbolearn`, three
  non-branded search-intent landing pages, honest proof in place of invented
  testimonials, broader upload support (images, scanned PDFs, `.pptx`, `.docx`).
- **Ten languages, complete** — the study screen, the tutor, every error a
  student can hit, and the server's own messages. Dictionaries are code-split,
  so a locale costs nothing on the routes that don't use it. **Any link can now
  name its language: `https://stydra.xyz/?lang=si` opens in Sinhala and stays
  that way** — see [Posting a link in someone's own language](#lang-links).
- **Money and metering** — every route that spends Anthropic tokens is metered,
  size-capped, and refunded on our own failures; the paywall is enforced
  server-side; a renamed Lemon Squeezy variant can no longer void purchases.
- **Silent failure** — a long sweep. Failed reads used to render as empty
  accounts, missing packs and finished loading states across a dozen screens.
  Discarded write errors used to lose work outright.
- **Security** — the open redirect on `/auth`, the invite tokens, over-wide
  reads, account deletion leaving personal data behind, avatar uploads trusting
  the uploader's filename and content type.
- **Correctness a student would notice** — streaks reading zero, the exam
  countdown a day out by timezone, the scheduler never showing a card again,
  the leaderboard scoring every friend zero, a double-click buying two
  generations.
- **The share link now leads somewhere** — a shared pack is the one loop this
  app runs for free, and it dead-ended. Packs are owner-only, so the full pack
  only ever reached that page for someone already signed in — and all three
  buttons on it said "Sign up free". Signing in bought a wall of read-only flip
  cards: no quiz, no review schedule, nothing in the account, and the pack gone
  when the tab closed. There is now a **Save to my packs** button that copies it
  into the reader's own account and opens it.
- **The last mile of signing up** — a stranger who liked the demo signs up and
  lands on `/claim`, which turns the pack they watched being built into the
  first thing in their new account. It had three ways to stop dead, and the
  worst of them fired on a timing every cold first visit is a candidate for:
  the screen re-ran itself when the language finished loading, cancelled the
  claim mid-flight, and left a brand-new account sitting on "Saving your
  pack…" with its pack already in the database. A dropped connection during
  the save did the same thing with no message at all, and the "try again"
  path was written but never wired to a button. Separately, `/auth` had no
  signed-in redirect, so everything that links to it — the share gate, the
  demo, the search-intent pages, the reset panel — dead-ended anyone who
  already had an account on an empty password field.
- **The pages a stranger sees first opened on a blank screen** — the app opens
  with a 750ms splash, which is a brand moment once you're inside it and a
  blank screen if you just arrived from a Google result. The wrapper skipped it
  for a hand-written list of public pages, and that list named six routes while
  nine others a signed-out visitor can reach were missing from it — including
  all three of the search-intent landing pages, whose only job is to be the
  first thing a stranger sees. `/pdf-to-flashcards` was loading with its
  headline in the page at `opacity: 0`, and a browser doesn't count an
  invisible paint as a contentful one, so the delay landed on the two speed
  numbers Google ranks with. There are no longer two lists that have to agree:
  a page gets the splash if it needs you to be signed in, which is the same
  question asked once.
- **The landing pages sent people to a screen that can't take what they came
  with** — `/pdf-to-flashcards` is headlined "Turn a PDF into flashcards" and
  its first step reads "Upload the PDF — drag it in"; `/youtube-to-notes` asks
  for a video link. Both pointed their main button at `/try`, which is a single
  textarea: no file picker, no URL field. So the visitor who arrived from Google
  holding exactly the thing the headline named was sent to the one screen in the
  product that cannot open it, after eight hundred words of persuading. Nothing
  errored — the closing copy had quietly been reworded to ask for "a few
  paragraphs from it" pasted in by hand, which is a page apologising for its own
  button. Those two now lead with `/upload`, which takes files and links, via a
  sign-up that remembers where they were going. Chasing that turned up a second
  bug behind it: `/auth` answered any signup carrying a `?redirect=` by skipping
  onboarding entirely, so the account was created **with no username** and
  nothing ever asked again — and usernames are what the friends list, the
  leaderboard and shared packs are keyed on. It had stayed hidden because
  `/claim` was the only link that carried one, and it runs onboarding itself.
- **And then dropped what they came with on the doorstep** — those buttons sent
  everyone to `/upload`, which always opened on its **text** tab. So the visitor
  who came from "Turn a PDF into flashcards", read the steps, signed up and
  waited out an email confirmation arrived at a textarea. The page knew what
  they were holding and the destination had a tab for it; nobody had connected
  the two, because the three input kinds were declared twice — once in the
  upload screen, once in the marketing component — with nothing joining them.
  They are one list now (`lib/upload-mode.ts`), the links carry `?mode=`, and
  `/upload` opens on that tab from the first paint. Behind it was one more: the
  signed-out gate builds its "come back here after signing in" link from
  `usePathname()`, which drops the query string, so anyone who reached
  `/upload?mode=pdf` from a bookmark or after their session expired was sent
  back to the bare page with the answer forgotten. That applied to every
  protected route with a query — `/pack/x?tab=quiz` too.
- **And the upload itself needed a mouse** — the real `<input type="file">` on
  `/upload`, `/solve` and `/profile` was `display:none`, which takes it out of
  the tab order, and the drop zone above it was a plain `<div>` with an
  `onClick`. A div can't be tabbed to and doesn't answer Enter, so there was no
  sequence of keystrokes that opened the picker: no file on `/upload`, no photo
  of a homework problem on `/solve`, no avatar. The fix has no JavaScript in it
  — the input is hidden the accessible way and the zone is a `<label>`, which is
  how a click has opened a file picker since 1999.
- **So did the AI tutor** — the toolkit grid on the signed-in home renders seven
  cards. Six are links. The seventh, the AI tutor, opens a panel already on the
  page rather than navigating, so it was written as a `<div onClick>` — meaning
  the one card in the toolkit that only a paying subscriber can see was the one
  card a keyboard tabbed straight past. It's a real `<button>` now, and a test
  checks every `onClick` in the app the same way rather than just this one.
- **Taking a share link back** — sharing a pack wrote a `share_id` to its row,
  and nothing in the app ever cleared one, so sharing was a one-way door: the
  button flipped to "copy link" and the pack stayed readable by anyone holding
  the URL for as long as it existed. A student who shared with one classmate
  could not undo it after it was forwarded. There is a **Stop sharing** button
  in the link banner now, and it only takes the banner down once the database
  confirms the id is gone — a revoke that row-level security filtered out says
  so rather than claiming the pack is private while the link still works. Share
  ids are also minted from `crypto.getRandomValues` instead of `Math.random()`
  now; they are the only thing standing between a pack and the internet.
- **"New link" meant "another link"** — the invite panel's **New link** button
  inserted a second row into `pack_invites` and showed the new token, leaving
  the first one valid for the rest of its seven days. So an owner who pressed it
  because they had posted the link somewhere they regretted came away with two
  working links instead of none — and nothing in the app deleted an invite at
  all, so there was no way to close the door either. A new link now withdraws
  the old one first, and a withdrawal the database refuses stops the new link
  being created rather than quietly leaving both alive. There is a **Cancel this
  link** button beside it for when the answer is no link at all.
- **Joining a pack was permanent** — the invite panel counted the people who had
  accepted ("3 joined") and that was all it did: the owner could not see who the
  three were and could not remove one, and a classmate who accepted an invite
  could not leave. Cancelling the link stops the next person and does nothing
  about the ones already in. So the one kind of access a student granted to a
  named individual was the one they could never withdraw. The panel now lists
  who is in the pack with a **Remove** beside each name, and anyone studying
  someone else's pack gets a **Leave pack** button. Both take two presses, and
  neither takes the name off the screen until the database confirms the row is
  actually gone. The list is owner-only: accepting an invite to study someone's
  notes is not consent to have your name shown to everyone else who accepted.
- **A pack could not be deleted** — not from the study screen, not from the
  dashboard, not from anywhere: nothing in the app ever deleted a row from
  `packs`. A student who uploaded the wrong file, or made a pack to see what the
  app did with it, or put something personal into one, had exactly one remedy —
  delete the whole account. There is now a **Delete pack** at the bottom of the
  pack, owner-only, two presses, with a line saying what else goes with it
  (the cards, your progress on them, any deep dives written from them, and
  everyone you invited). It waits for the server before sending you back to the
  dashboard, so a delete that failed says so instead of hiding the pack from the
  one screen that would have shown you it was still there. Deep dives whose pack
  is gone no longer appear in the library as untitled articles linking nowhere.
- **Deleting an account left rows on other people's screens** — the cleanup
  deleted nine tables by "this account's id" and left the rest to a database
  foreign key that a comment claimed swept up the rest. Nothing here had ever
  checked that claim, and the rows in question are not the deleted person's
  anyway: a classmate who accepted an invite has a membership row and card
  progress on a pack they don't own, and neither is reachable by that id.
  Their profile counts those memberships for an achievement, so it credited them
  with joining packs that stopped existing. All five tables are now cleaned up
  explicitly for every pack the account owned — correct either way, since if the
  cascade is real those deletes match nothing — in batches, over a paged list of
  packs rather than the first thousand. The invites the account sent go too;
  they were keyed on a different column and no list ever named them.
- **The comparison table said things about competitors that aren't true** —
  the landing page's side-by-side marked Turbo AI as unable to make flashcards
  from your material and unable to chat about your notes, Anki as having no
  spaced repetition, and Solvely as having no photo solver. Those are the three
  products' headline features. The code comment directly above the table said
  pretending competitors lack the basics "reads as a lie and costs more trust
  than it wins", and the `/vs/turbolearn` page listed those same four
  capabilities under "What both tools do" — so the site contradicted itself, and
  the page a visitor sees first was the wrong one. A student who has used any of
  those three catches it and stops believing the six rows that are true, which
  are the actual reason to switch. Every claim was re-checked against each
  product's own public pages and now lives in one file with the URL and date it
  was read from; both pages render from it, and a test fails the build if the
  date under the table stops matching, in every language the site ships in.
- **The only thing the settings screen could do with a student's work was
  destroy it** — /privacy tells the reader they have "the right to obtain a
  copy" of their personal data and points them at settings, where the one
  control that had ever acted on their data deleted the account. There is now a
  **Download** button there that writes a JSON copy of every pack, exam date,
  study session, card rating and deep dive, and an **Export cards** button on
  every pack that writes a CSV Anki, Quizlet and Excel all read. Both are built
  in the browser under RLS, so there is no new route, no service-role key and
  nothing new to pay for. Neither Turbo AI nor Solvely advertise an export, and
  "can I get my cards back out?" is what a sceptical student asks before typing
  anything in. The details that quietly ruin an export are covered: a comma or a
  quote inside an answer, a card starting with `=` that a spreadsheet would
  execute, a Japanese card that Excel renders as mojibake without a byte-order
  mark, a pack title that would turn into a path. And a read that came back
  capped or failed is named inside the file and reported on the screen, rather
  than handed over as everything — that file is the copy someone keeps after
  deleting their account.
- **A failed read is not a celebration** — the three screens a student
  actually studies on answered a dropped connection with good news, because
  supabase-js reports failure in `error` rather than by throwing and an
  unchecked failure arrives as an empty array. `/review` said "All caught up!",
  which is the one message that sends someone away from the app for the day;
  `/weak-spots` said they had crushed every card they'd got wrong; and the home
  said "You're all clear" — or, to a student with a full library, "Create your
  first pack". The home was the worst of the three, because it doesn't stop at
  words: its progress ring is filled from what's due, so with that zeroed by
  the failure the ring read 100% for anyone whose browser remembered a single
  card reviewed today. All three now say what happened, offer a retry that
  actually re-reads, and keep whatever did arrive on screen above the warning.
  A test enumerates the screens from disk, so the next one to page a read is
  covered without anyone remembering to come back.
- **Every number printed in a language that wasn't the reader's.** `t()` takes
  the reader's locale as its first argument and then filled the `{n}` holes in a
  sentence with `String()`. So the locale was right there, in the same function,
  and the numbers came out English anyway: forty-six `{count}` keys plus every
  XP total, streak, achievement goal and character count. A German student read
  `48,210 characters` where German writes `48.210`, and 48,210 in German means
  forty-eight point two. An earlier pass had fixed the ten call sites that were
  remembered and missed the forty-odd that weren't — which is the ratio you get
  from a rule nothing enforces. The rule now lives in the interpolator, so every
  existing and future `{ count: n }` is correct by construction and the
  remembered call sites got their manual formatting taken back off. Six more
  renders never went through `t()` at all — bare `{xp}` and `{stat.value}` in
  JSX, which the resolver can't reach — and file sizes used `toFixed`, which
  writes a full stop in every language; `4.2 MB` reads as four thousand two
  hundred where the decimal mark is a comma. One line of the upload panel was
  still hardcoded English, on screen for the whole wait the student came for.
  Tests read the screens off disk and assert the raw forms are *gone*, since
  "this file formats something somewhere" is satisfied by whichever call site is
  still correct.
- **Six writes trusted the database to know whose row they were aimed at.**
  Two that rewrite a pack, one that publishes a pack to the open internet, one
  that deletes a deep dive, and the two that accept and end a friendship were
  all filtered by a row id and nothing else. What stopped each of them from
  landing on somebody else's row was a row-level-security policy set up in the
  Supabase dashboard — `db/` holds this branch's migrations and not one line of
  those policies, so nothing in the repo has ever been able to say what they
  allow. The friend request accept was the plainest: `id = <row>` and no more,
  so what made a request the recipient's to answer rather than the sender's was
  a policy nobody here has read. Each write now names the owner — the accept
  names the recipient, the remove says "and I am one of the two", since either
  side can end a friendship — and a new test sweeps every write in `app/` and
  `lib/` for the same rule, with one documented exemption. The policies still
  matter; this is the half of the pair that lives in the repo, and because all
  six already go through `wroteNothing`, a filter that matches nothing is a
  message on screen rather than silence.
- **A dropped request showed the upgrade wall to people who had already paid.**
  `readPlan` answers null for exactly one thing — the query failed — and its own
  docblock has always said callers must treat that as "unknown", never as
  "free". All six callers wrote `?? "free"` anyway. So a timeout on the four
  screens that put their whole body behind a plan check produced the upgrade
  wall, with a live checkout button on it, in front of a subscriber: `/deepdive`
  and `/friends` offered Pro to a Pro subscriber, `/podcast` offered Max to a
  Max one, `/voice-tutor` showed the Pro pitch — and it started at "free", so
  every subscriber saw that pitch flash on every visit — and `/upload` told a
  Pro account with three packs this month that it had used up free packs it
  doesn't have. The cheap outcome is a confused student; the expensive one is a
  second subscription to the plan they already pay for. The plan now stays
  unknown until an answer arrives, and a new `PlanUnknown` stands in its place
  with a retry, because the alternative for somebody staring at a wall they
  already own is to buy it again. `/upload` lets the request through instead and
  the server decides — `enforcePlanQuota` has the service role and is what
  actually refuses.
- **Both paywalls sent a subscriber to a form instead of their own account.**
  A student who already pays doesn't go through checkout to change tiers — a
  second checkout charges them twice for overlapping months — so they go to
  Lemon Squeezy's customer portal, which prorates. There are two URLs that could
  mean "the portal". One is `customer_portal_url`: signed, per-subscription,
  already stored on the profile row by the webhook, and it opens on their
  subscription with the plan switch right there. The other is `/my-orders`,
  which knows nothing about who is looking at it — it asks for an email address
  and mails back a link, so the upgrade finishes in an inbox rather than in the
  tab they were standing in. The Max wall on `/podcast` and the paid-cap prompt
  on `/solve` used the second one unconditionally, and those are the two
  highest-intent upgrade moments in the app: a Pro subscriber who just tried to
  use Max, and a Pro subscriber who just ran out of solves. Neither screen read
  the column at all. Three other screens did read it and each wrote the fallback
  by hand, six times over. The choice now lives in one function, both screens
  read the column, and the tests fail if any file outside `lib/checkout.ts`
  names the lookup form again.
- **One subscription expiring cancelled the plan another one was paying for.**
  The watermark above applies subscription events in the order the subscription
  changed rather than the order they arrived, which is right for one
  subscription and exactly wrong for two — and a student on Pro who buys Max
  from an upgrade wall has two, because a fresh checkout is a fresh
  subscription. Cancel the Pro one, wait out its grace period, and its expiry
  arrives carrying a timestamp genuinely newer than anything on the row. It
  passed the watermark and set a Max customer to free, and nothing corrected it
  until the Max subscription renewed weeks later. A Pro *renewal* did the same
  thing more quietly, demoting them a tier with nobody having cancelled
  anything. Time can't tell those apart because time isn't what's wrong: the
  event is about a subscription that no longer pays for the account. The id now
  travels with the write, and an event may lower the plan only when it comes
  from the subscription that granted it. Two things fail open on purpose — an
  event granting the same tier or better is never checked at all, so an upgrade
  is never stuck behind the subscription it replaces, and a row that doesn't
  know which subscription paid still lets a downgrade through, since refusing
  those would keep cancelled accounts paid-up forever. The two conditions are
  separate `or=` parameters rather than one merged expression, because PostgREST
  ANDs its query parameters and folding them together would have turned the
  watermark into something a stale event could satisfy by merely owning the
  plan.
- **A bad checkout id looked exactly like a database outage.**
  The webhook identifies the buyer from the `user_id` our own checkout links
  attach, and that value goes to Supabase as a filter on a uuid column. If it
  isn't a uuid, Postgres answers `22P02 invalid input syntax for type uuid` —
  and all the route knew was that the write had failed, so a purchase that could
  never be applied logged the same line as a Supabase blip and returned the same
  500. Lemon Squeezy then retried, re-sending the identical id, to fail the
  identical way, while the person who had just paid us sat on the free tier. The
  shape is checked before any of that now. Nothing is written, the answer is 200
  because no retry of that payload can ever work, and the log line says PAID BUT
  NOT MATCHED and carries the buyer's email, since applying it by hand is the
  only thing left that can. The two "we can't match this to an account" exits are
  told apart in the response body as well as the log: one is a purchase made
  outside our links, which is expected, and one means our own checkout built a
  bad id, which is a thing to go and fix. The uuid check itself now lives in one
  file — account deletion had its own copy, guarding its own interpolated
  filter — along with the small helper that makes a value from a webhook safe to
  put in a log line, because a newline in one forges a second entry and a
  kilobyte of one buries the rest of the request.
- **A pack that failed to load still extended the streak.**
  The pack screen logged a study day the moment it mounted, before it knew
  whether there was a pack. So the two mounts that aren't studying counted as
  studying: a read that failed, where the screen says so and offers a Retry
  button, and an id that isn't a pack, where it says not found. A student
  sitting in front of "we couldn't load this" was having their streak extended
  by the error. The streak is most of why anyone comes back, and one that counts
  days you couldn't study is worth nothing. It now logs only when a pack
  actually arrived. It still logs on load rather than behind a click, unlike the
  quiz and the daily review — this is the screen the study guide is on, and
  reading it is studying, so there is no click a student who reads and closes
  the tab would ever make. Rating a card logs the day too now, which it didn't:
  the load's call is fire-and-forget and swallows its own failures by design, so
  a Supabase blip during the mount used to cost the whole day even when the
  student then sat and rated forty cards.
- **The upload limits told most of the world their own numbers in English.**
  A route has no idea who is reading it, which is the entire reason a failure
  travels as a code plus the numbers to fill the sentence in: the browser picks
  the words and writes "41,9 MB" to a German reader and "8,50,000 characters" to
  a Hindi one. Six places turned their numbers into text before sending them —
  four megabyte counts built with `toFixed(1)`, `Math.round` and a bare
  division, and a helper that rounded character counts to "80k" and "1.5M". The
  formatter only touches a value that is still a number, so those passed
  straight through: a fully translated Japanese or German sentence with Latin
  digits, an English magnitude suffix, and a full stop where most of Europe
  writes a comma, sitting in the middle of it. The size cap is the first thing a
  new student can trip over, so for some of them that was the first sentence
  they ever read from us. The numbers now travel as numbers, and the unit moved
  out of the code and into every locale's template. Two smaller things fell out of
  it. The megabyte rounding lives in one place instead of five, with sizes
  rounding up and caps rounding down, so a file one byte over can no longer
  produce "that file is 4.3 MB and the cap is 4.3 MB" — the app refusing
  something it had just finished saying was allowed. And the character counts
  are exact rather than rounded, which retires the same collision at "80k, and
  the limit is 80k"; two exact numbers can't read as equal, and grouped digits
  are no harder to read than a suffix. The English `error` sentence still spells
  its numbers out, because that one is written for the log.
- **A retried Lemon Squeezy delivery could set a paying customer back to free.**
  Lemon Squeezy retries a delivery that failed by re-sending the payload it
  already sent, and the webhook applied whatever arrived, in arrival order. So:
  a subscription expires, our handler 500s on it (a Supabase blip, or a variant
  renamed past "Pro"/"Max", which it 500s on deliberately), the student
  resubscribes and correctly lands on `pro` — then the retry of the expiry
  arrives and `subscription_expired` sets them to free, on every screen at once,
  with nothing to correct it until the next renewal weeks later. An exact
  re-delivery of a *successful* event is the same shape, quieter. The fix is a
  watermark: each event carries the moment the subscription changed, and the plan
  is only written when that beats what the row already records. The comparison
  rides inside the UPDATE's own filter rather than a read followed by a write, so
  two deliveries in flight can't both decide they're the newer one, and `lt` not
  `lte` means an identical re-delivery is refused rather than reapplied. A
  refused event answers 200 — 500 would just put it back in the retry queue to be
  refused again. The 0-row update that a refusal produces is the same 0 rows a
  missing profile produces, so it asks which one it is instead of finding out by
  inserting: guessing wrong there creates the duplicate profile row that reads as
  an unsubscribed account. And a database that doesn't have the column yet
  (42703, or PGRST204 from the schema cache) falls back to writing the plan the
  old way and logs the migration's filename, so the deploy is safe to land before
  the SQL does.
- **Anyone at a signed-in laptop could take the account from /reset-password.**
  The page that sets a new password without asking for the old one decided
  whether to show its form by asking whether it had a session —
  `data.session ? "ready" : "expired"`, plus a listener branch that accepted
  `SIGNED_IN`. Every signed-in visitor has a session. /settings does the same
  job and keeps its form disabled until you type your current password and it
  verifies that with `signInWithPassword`, so the check that screen enforces was
  one typed URL away from being skipped: on the shared or school laptop this
  whole branch already assumes, the next person types /reset-password, sets a
  password, and keeps the packs, the streak and the subscription. Supabase can't
  be asked after the fact whether a session came from a recovery link, and the
  client strips the link's fragment once it has read it — but only behind an
  `await`, so `lib/recovery-link.ts` is read synchronously at module scope,
  before the strip, and demands both halves: `type=recovery` alone is a string
  anyone can type, and an access token alone is a magic-link or signup callback.
  A signed-in visitor now gets a screen pointing at /settings, which is where
  both answers live. Fourteen mutations of the gate and the decision are killed
  by the tests.
- **Every AI prompt naming the wrong language, and the photo solver eating half
  its own answer.** The line that tells the model which language to write in —
  the one every AI route appends — named it by its endonym, so the prompt said
  "write in Português" and "write in 中文". Neither of those picks a region or a
  script, while the app's own dictionaries and date formats are `pt-BR` and
  `zh-CN`: a Simplified-Chinese interface could come back wrapped around
  Traditional-character flashcards. `config.ts` already had the English-names
  table for exactly this, with a comment saying so. Worse, `/solve` ended its
  prompt with a hardcoded "write the text after each label in Sinhala" — a
  leftover from when there were two languages — so seven of the nine got a
  prompt naming their language and then naming a different one. And the screen
  read that labelled reply with `line.startsWith("HINT:")`, keeping the matching
  line and discarding the rest: a two-line hint lost its second half, and the
  student read a complete-looking sentence with no way to tell there was more.
  A model that bolded the label matched nothing at all, and the whole reply went
  on screen as the hint, labels included, collapsed into one paragraph. The
  parser now lives in `lib/solve-hint.ts`, matches a label through its markdown,
  gives each label every line down to the next one, and if the format didn't
  hold at all still never shows a student the word SUBJECT.
- **The photo solver telling the API a PNG was a GIF.** `/solve` redraws every
  upload through a canvas to downscale it, then reported the format it *asked*
  `toDataURL` for. That is a request, not an instruction: PNG is the only format
  the HTML spec requires a browser to encode, and for anything else it silently
  answers PNG instead. No browser encodes GIF — verified in-page. So a GIF, a
  format both image routes explicitly accept, went to Anthropic as PNG bytes
  labelled `image/gif`: a payload its own magic bytes contradict, which failed
  every time and failed as an *upstream* error, reading as "the AI is broken" to
  the student and as a provider problem in our logs. The media type is now read
  back off the data URL the browser actually produced. Also fixed in the same
  pass: `getContext("2d")!` threw inside a load handler where nothing caught it,
  leaving the promise unsettled and the upload waiting forever; a zero-pixel
  image uploaded an empty payload; the failed-decode fallback labelled every
  file `image/jpeg`; the format list existed in three places; and all nine
  languages offered three of the four formats the routes accept.

- **The sitemap telling Google every page changed on every build**
  — `lastmod` was `new Date()`, so each deploy submitted all eight public URLs
  as having changed that minute, including a privacy policy declared
  `changefreq: yearly` two lines down. Google's answer to a `lastmod` it can
  show to be wrong is to stop believing the value for the whole property, so
  the cost lands on the pages that really did change — the demo and the three
  search landing pages this branch exists to rank. Separately the homepage was
  submitted as `https://stydra.xyz/` while the page itself declares
  `rel="canonical" https://stydra.xyz`; same resource, two strings, and the
  string is what "Submitted URL not selected as canonical" compares — on the
  one URL that matters most. The page list, its dates and the canonical form
  now live in one module that both `sitemap.ts` and `robots.ts` read, so a URL
  can't be submitted in one spelling and declared in another. Dates are
  hand-set and date-only; the rule for bumping them is written next to them.
- **The auto-grader answering in English when it couldn't grade**
  — free recall is the part of the app a student types into, and every way the
  grading call can fail — a bad gateway, the 45-second deadline, a model reply
  JSON.parse can't read — landed on the same fallback: a 200 carrying an
  English sentence, which the screen printed verbatim. The other two failures
  on that screen were already translated, and the sentence they use says the
  same thing in all nine languages. So the likeliest failure was the one that
  answered in the wrong language, mid-session, to someone who had just written
  an answer in theirs. The suite that checks translated failures couldn't see
  it: it reads `error` and `code` pairs, and this was a success with prose in
  it. The route now sends a verdict and no words, the screen supplies them, and
  the same helper covers the other four places a model-written string reaches a
  screen — including one that would have rendered a blank message and spoken
  silence on the voice tutor.
- **The retention cron reporting a quiet day when it had read nothing at all**
  — the run starts by listing every account, and that read was a hand-rolled
  loop that broke on error without recording it. A failure on the first page
  left the list empty, so the send loop walked nothing and the job answered 200
  with `sent: 0` — which is exactly what a day when nobody has cards due looks
  like. Vercel Cron files that under success. The retention engine hadn't run,
  and the only trace was a number with a perfectly ordinary explanation. A
  failure on a later page was quieter still: the run emailed the front of the
  user list and called it everyone. The paging helper the rest of the codebase
  uses exists to tell a complete read from a partial one, but it counts rows and
  the auth API counts pages, so this one read never got it. It has a
  page-counted sibling now: a run that cannot read a single account fails
  loudly, a run that read part of the list still emails them and says
  `truncatedUsers` in its own response.
- **The retention email that only ever reached the same few students**
  — the daily cron spends three round trips on each recipient (a model call for
  the subject, the send itself, a write marking them done) and had no idea it
  was on a clock: it kept starting sends until the platform killed the function
  mid-request. That kill is abrupt, so the run's own summary never got written —
  a truncated run left a timeout in the log and no number anywhere. The line
  meant to give it room, `maxDuration = 60`, was doing the opposite: this
  project runs on Fluid compute, where the platform's own default is 300, so it
  had been cutting the budget to a fifth. The expensive part was quieter.
  Supabase returns users in a stable order and the once-a-day guard only knows
  about today, so every run walked the same list from the same end and stopped
  in about the same place — the same prefix got a reminder daily and everyone
  past the cutoff got one never, which is the retention feature simply not
  existing for them. Recipients are now ordered by who has waited longest, off
  the mark the cron already writes, so a run that can't reach everyone reaches a
  different set tomorrow; the ceiling is the platform's real default; and a run
  that does run short stops before the kill and reports exactly how many people
  it had to leave.
- **The duplicate profile row, still reachable from the screen everyone uses**
  — two earlier fixes went and removed every hand-rolled "select, then insert
  if nothing came back" in the app, because a second `profiles` row is not
  cosmetic: reads use `.single()`, which PostgREST answers with PGRST116 for
  "more than one row" exactly as it does for "no rows", so the second row makes
  a paid plan read as free and nothing logs an error. /onboarding could still
  open that window by itself. Its guard was `saving`, which is React state and
  reads false for a frame after the first call — and the guard was on the
  button only. The Enter handler called through directly, and a held Enter key
  auto-repeats about thirty times a second, so the fastest route to two profile
  rows was leaning on a key. `db/profiles-unique.sql` is the backstop for
  exactly this, and it has been run — see the applied section below. Both writes
  on that screen now go through the same ref-based guard the spending buttons
  use, and the demo-pack insert with them — that one put two identical packs in
  a brand-new library. The username rules moved into one module on the way
  past: /onboarding and /settings each carried their own copy of the same
  min/max/charset ladder and had already drifted — only one input had a
  `maxLength`, and /settings' Save button matched `if (!name) return;` on a
  field of spaces and did nothing at all, with no message.
- **The quiz that paid in a currency we don't have** — the results screen
  announced "+{score × 15} XP earned" and no account anywhere received it.
  Every level in Stydra is derived, not banked: the home, the dashboard, the
  leaderboard, the profile and the knowledge map all compute XP as ten per
  flashcard in the library. So a student who scored 10/10 was told they'd
  earned 150 XP, opened their profile, and found the number they left with —
  and the start screen had sold it to them first ("earn XP at the end").
  The quiz also never logged the study day, which is the thing it genuinely
  earns. The pack screen logs one when it loads, so pack → quiz was covered by
  accident; /upload links straight to the quiz from its success screen, and a
  student who uploaded their notes and went to test themselves lost the day and
  the streak with it. Now the day is logged from the first answer, and the
  results screen shows the streak it kept instead of XP it can't grant. The
  score and the verdict moved into one module on the way past: the score was
  computed twice, and the trophy and the sentence under it came off two
  separate copies of the same two thresholds.
- **The double-press that lost a card** — the daily review waited for the
  network before moving on, so on a slow connection the card a student had just
  rated stayed on screen, answer showing, buttons live. The second press that
  invites rated the *same* card again: written twice, counted twice, and
  advanced twice — so the card after it was never shown. Nothing said so. The
  session state is now a small reducer of its own, the card moves first and the
  write follows it, and a rating that fails to save is said out loud and stays
  said instead of being cleared by the next card that worked. The same screen
  also read `e.key === "1"` for the shortcut printed on its own buttons, which
  on the AZERTY keyboard France types on is "&" — the shortcut simply did
  nothing in a language we ship. Both study loops now read the physical key,
  and the number pad works.
- **Getting back in** — a forgotten password used to be permanent. The only
  "email me a reset link" button was behind the sign-in wall, and the link it
  sent landed on a form that asks for the password you forgot. There is now a
  `Forgot password?` on the sign-in page and a `/reset-password` page for the
  link to land on. Pressing Enter on the sign-in form also signs you in, which
  it never did before.
- **The way out of a public page** — `/feedback` is linked twice from the
  landing page footer and exists so a student locked out of their account has
  somewhere to write from. Both its exits, "← Back" and "Back to studying",
  pointed at `/dashboard`, which the signed-out gate bounces to `/auth`: the way
  out of the app's one support channel was a sign-in form. The dead-invite card
  was worse — one control, "Go to dashboard", shown to the one person an invite
  is ever for, a classmate who by definition hasn't got an account. All three
  now go home instead, with the label following the destination, and a test
  walks the import graph from every route to catch the next one.
- **The demo's length rules, said before the press** — `/try` enforced two
  numbers and showed neither. Under 80 characters the button took the click,
  spent the wait, and answered "Add a bit more material", which never says how
  much more; and 80 was written out in both the page and the route, so the day
  the server's number moved the page would have kept letting the press through.
  Over 6,000 it said nothing at all and quietly built six cards out of the
  opening tenth of whatever was pasted — indistinguishable, to the reader, from
  a product that is bad at its job. Both numbers now live in
  `lib/demo-limits.ts`, the hint appears while they type, and the press quotes
  the count.

- **Your subscription id was in a web page** — the settings screen read the
  whole profile row to render four things, and `profiles` is the table the
  Lemon Squeezy fields sit on: the subscription id, the customer id, the date
  the plan last changed. All three were in the page's network response, on the
  screen a student is most likely to have open with somebody sitting next to
  them. It now asks for the four fields it shows, and a test refuses any read
  that asks for a whole row it isn't going to render.

- **A request that went nowhere left the screen turning forever** — `fetch()`
  in a browser has no timeout. Not a long one: none. A phone that walks out of
  wifi mid-upload, a café portal that swallows the connection, a proxy that
  accepts the socket and answers nothing — the promise simply never settles, so
  the spinner runs, the button stays disabled, the lecture is still in the box
  and the only way forward is the reload that loses it. Four screens had no
  `catch` at all on top of that, so an ordinary dropped connection did the same.
  All 25 requests the app makes now have a deadline sized to what they're doing
  — thirty seconds for a read, two and a half minutes for a generation, five
  for an upload off a phone — and say *"that took too long to answer"* in the
  reader's own language when it passes. The transcript route got the same
  treatment server-side, where three providers ran in sequence with no timeout
  between them: the first one to go quiet meant the other two never got a turn.

- **The rewritten card that vanished without a word** — `/upload`'s autosave
  exists because there is no second Save button behind the first: rewrite a
  card, click the next one, and the change was on screen and nowhere else. Both
  of its failure paths set a message saying the edit didn't save, and neither
  sentence was ever drawn — `error` has two render sites on that screen, and an
  autosave only runs once the pack is saved, which is the exact moment both of
  them stop rendering. So a dropped write was pixel-for-pixel identical to a
  successful one, on the screen whose whole job is that you don't have to think
  about saving. It says so now, over the pack, and Save is still there to press.

- **The lecture screen promising a backup it isn't making** — `/notes` prints
  *"Saved on this device as you speak, so a refresh won't lose it"* under a live
  transcript, in ten languages, and printed it whether or not the write had gone
  anywhere. Three ways it fails and none are rare here: storage off in private
  mode or in the partitioned context an in-app browser hands a link opened from
  TikTok, which is how most of this app's students arrive; the origin's one 5 MB
  allowance full, shared with every photo the solver is holding; or a session
  that never resolves, which on this screen can run the length of a lecture. The
  cost of being wrong is fifty minutes of unrepeatable audio under a sentence
  saying it's safe. The write reports whether storage took it now, and a refusal
  replaces the promise with an announced warning and a button that copies the
  transcript out — copy, not download, because this is a phone in a lecture hall
  and a .txt in the downloads folder is harder to find again than the notes app
  it's headed for.

- **A pack that failed to generate still cost one of the three** —
  `/api/generate` spends a free account's monthly pack before it calls the
  model, which it has to, and hands it back when the generation came to nothing.
  It measured "nothing" as *not one byte reached the browser*; the screen
  reading that stream measures something else and throws the attempt away unless
  a step or a card arrived, because a title and a list of terms is the shape of
  a truncated response rather than a pack. Between those two definitions sits an
  ordinary outcome — the model names the pack, then hits its ceiling. Bytes
  arrived, so the charge stood; nothing keepable arrived, so the student was
  told it failed. Down to two packs for the month, for a failure notice. One
  function decides now, and the route runs it over what it re-emits rather than
  counting bytes on a socket.

- **And the meter on the screen kept the charge anyway** — `/upload` draws
  "1 of 3 packs used" from a count taken before the press and adds the spend
  itself the moment the route answers 200, rather than paying for a round trip
  to learn a number it already has. It never took one back. So even with the
  refund above, the student read *"we couldn't build a pack from that"* and,
  directly underneath, that they had two of three left — wrong until something
  reloaded the page, and wrong in the direction that sells an upgrade.

- **The demo promising to keep a pack the browser won't hold** — `/try` printed
  "create a free account and this pack lands in your library" on the strength of
  one `localStorage` write whose failure was swallowed. The visitor most likely
  to be told the demo had saved their pack was the visitor it hadn't: the one
  arriving through the link in a TikTok profile, into that app's own webview,
  where storage is partitioned, ephemeral or refused. They watched six cards
  appear, made an account, and landed on an empty upload form. The write is read
  back now — a webview that accepts a write into a store that isn't there
  doesn't throw, it just answers null next read — and when it comes back false
  the panel withholds the promise, says why out loud, and hands them their cards
  with a copy button that can't claim a copy the browser refused.

- **And the last exit out of `/claim` left the account without a name** — the
  screen that turns a demo pack into a new account's first pack has two ways off
  it, and only one asked whether the account had a username yet. The other — *no
  pack to claim* — replaced straight to `/upload`. That is the same hole
  `?redirect=` had, landing on exactly the person the carry-over was built for:
  the pack didn't survive the walk to sign-up, so they arrived empty-handed, and
  left with no username — which is what the friends list, the leaderboard and
  shared packs are keyed on, and nothing anywhere asks again. Both exits share
  one function now, and the empty-handed one carries its reason with it, so the
  form they land on says what happened and that the cards they copied off the
  demo will do.

There is a test suite now (`npm test`) where there wasn't one.

---

<a id="funnel-events"></a>

## Done — `db/funnel-events.sql` (applied 2026-09-07) 📊

**Verified in production.** `select count(*) from funnel_events;` answers, which
is the table existing; on the day of the check it held rows, and both columns
added to it after the fact — `locale` and `path` — came back on a
`select`. Before this ran, every insert from the deployed code was answered
`42P01 relation does not exist`, logged, and swallowed.

**What it is for.** It creates `funnel_events`, the one table this app keeps its
own numbers in. Every step of the path a visitor takes — the landing page
loading, the demo being run, the account being made, the checkout being opened
— writes one row here, and reading those rows back is the only way to answer
"where do people stop". Meta's own dashboard answers a different question: it
reports what its pixel managed to see, which on this app's audience is a
fraction, and it reports it about advertising rather than about the product.

**Nothing breaks while you wait, and nothing works either.** The route that
writes these rows answers `204 No Content` on every outcome by design — it is
told what already happened and can refuse nobody — so with the table missing
the insert fails, a line naming `42P01` goes to the Vercel log, and the visitor
is never affected. That is the intended failure and it is also the trap: the
site looks perfectly healthy and every number is zero.

**What was done.** The whole contents of
[db/funnel-events.sql](db/funnel-events.sql) were pasted into the Supabase SQL
editor and run. If you ever rebuild this database, this is the instruction: open
the SQL editor, paste, and press Run. It should say
`Success. No rows returned`. Safe to run twice — every statement in it is
`if not exists`.

**What to check afterwards.** Load `https://stydra.xyz/` in a normal browser
tab, then run `select event, count(*) from funnel_events group by event;` in the
SQL editor. A `page_view` row should be there within a second or two. If the
count is zero, the Vercel function log for `/api/events` says why.

**A note on what is in it.** No names, no addresses, no pack contents. A random
visitor id held in that browser, which page was loaded with any id in the path
replaced by `*`, the advert parameters from the URL, and the account id once
there is one. Row-level security is on with no policies, so the publishable key
that ships in the app's JavaScript cannot read a single row of it; only the
service-role key on the server can, which is the same shape `api_usage` uses.
Deleting an account deletes the rows that carry its id.

---

<a id="anon-try-cookie"></a>

## Done — `db/anon-try-cookie.sql` and `ANON_COOKIE_SECRET` (applied 2026-08-25) 📱

**Verified in production, both halves.** `anon_try_usage.anon_id` exists and
carries its index — the file is safe to run again and changes nothing if you do,
since both statements are `if not exists`. The secret went into Vercel
Production on 2026-08-25 and was confirmed live on 2026-08-26 by a real
`POST /api/try` that came back 200 with a signed `stydra_try` cookie on it. That
cookie only mints when the secret is present, which makes its existence the
proof — the check is recorded in [RESUME.md](RESUME.md). So the lifetime cap
keys on the browser and the IP address is down to an hourly ceiling, which is
the whole point: the CGNAT refusal that would have eaten the paid mobile traffic
is closed.

**What it is for.** The free demo at `/try` calls a paid model with no account
behind it, so it is capped: one demo per visitor, ever. Until this runs,
"visitor" is a salted hash of the IP address — which is a fair identity for
home broadband and the wrong one for the traffic an advert buys. Mobile
carriers put thousands of phones behind a single egress address, so the first
person through spends the address's one demo and everyone after them reads
"You've already used the free demo." They haven't. They just tapped the same
advert from the same network.

This adds an `anon_id` column to `anon_try_usage` and an index for it. With it,
the lifetime cap counts a signed HttpOnly cookie the route sets on the visitor's
own browser, and the IP is demoted to what it can actually do honestly: an
hourly ceiling that stops one address running the demo hundreds of times.

**Two things, and neither works alone.** The column is one; the signing secret
is the other. With the secret unset the route never mints or reads a cookie and
counts on the IP exactly as it does today, and with the column missing it says
so once in the log and falls back to the same path. So the order does not
matter and neither half can break the site on its own — but neither half does
anything until both are there.

**How it was done, and how to do it again on a new project.**

1. Paste [db/anon-try-cookie.sql](db/anon-try-cookie.sql) into the Supabase SQL
   editor and press Run. It should say `Success. No rows returned`.
2. Generate a secret and add it to Vercel Production without it passing through
   a browser field:

   ```
   openssl rand -hex 32 | npx vercel env add ANON_COOKIE_SECRET production
   ```

   Generated this way it never enters a browser field and nothing ever needs to
   read it back — the route only ever signs and verifies with it.
3. Redeploy, because an environment variable added after a build is not in it.

**What to check afterwards.** Open `https://stydra.xyz/try` in a fresh private
window and run one demo. In the browser's devtools, Application → Cookies should
show `stydra_try`, marked HttpOnly, with a value ending in a dot and a hash. In
the SQL editor, `select anon_id, created_at from anon_try_usage order by
created_at desc limit 5;` should show that row carrying an id rather than a
null. Then run a second demo in the same window: it should be refused, which is
the cap still doing its job. A second private window is a second visitor and
should get its own demo — that is the whole change, and it is the thing to
verify before spending anything on mobile traffic.

**If you want to change the hourly ceiling.** `ANON_TRY_IP_PER_HOUR` sets how
many demos one address may run in an hour once the cookie cap is on; unset, it
is 25. Raise it only if a campaign is genuinely big enough to put more than
that many real people through one carrier in an hour — which at the spend in
`META-ADS-PLAN.md` it is not.

**A note on what is in it.** `anon_id` is a random UUID this app generates and
signs. It is not the visitor id used for the funnel log — that one is readable
by the page and this one deliberately is not, because a limit decided on a value
a page can rewrite is not a limit. It carries no name, no address, and nothing
about what was generated. Row-level security on `anon_try_usage` is unchanged.

---

<a id="profile-attribution"></a>

## Done — `db/profile-attribution.sql` (applied 2026-09-07) 💰

**Verified in production.** All eight `signup_` columns answer a `select` on
`profiles`, and `profiles_signup_campaign_idx` is on the table — checked by
name against `pg_indexes`, not inferred from the file having run. The campaign
report the file defines reads `signup_utm_campaign`, and it is one of the eight.

**What it is for.** It adds eight nullable columns to `profiles` recording the
advert that brought each account: the `utm_*` parameters, Meta's click id, the
page the click landed on, and when it happened.

**Why it cannot be worked out later.** `funnel_events` measures the path —
landed, ran the demo, signed up. It cannot measure the money. The row that
proves revenue is the Lemon Squeezy webhook, which arrives days or weeks later,
from a server, with no browser and no visitor id attached to it. There is
nothing in that request to join back to the click. The account is the only
thing present at both ends, so the campaign is written onto the account at
sign-up and stays there. Then the report is one query:

```
select signup_utm_campaign, plan, count(*)
from profiles group by 1, 2 order by 1;
```

**Why the order matters.** This is a *first touch* — the visit that introduced
someone to the product, captured once and never overwritten. An account that
signs up while these columns are missing has no second chance to be attributed:
the app saves the username, logs a line naming this file, and the campaign is
gone. So this goes in before the first advert, not after the first purchase.

**What was done, and what to do on a fresh database.** Open the Supabase
SQL editor, paste the whole contents of [db/profile-attribution.sql](db/profile-attribution.sql), and press Run. It
should say `Success. No rows returned`. Safe to run twice — every statement is
`if not exists`.

**What to check afterwards.** Run `select signup_utm_campaign, count(*) from
profiles group by 1;` — it should answer, with every existing row under `null`.
Then open `https://stydra.xyz/?utm_source=test&utm_campaign=check-me` in a
fresh private window, make an account, finish the username screen, and run it
again: the new account should be sitting under `check-me`.

**A note on what is in it.** Only what was in the URL of a link we published —
parameters we set ourselves and Meta's click id. No names, no addresses,
nothing typed. The landing path has any id segment replaced with `*` before it
is stored, so a pack id cannot reach a marketing report. All null is the
ordinary state of an organic sign-up, and an untagged visit deliberately stores
nothing at all: a first touch recorded for an organic reader is the record that
would refuse the advert click a week later.

---

<a id="profiles-plan-grant"></a>

## Done — `db/profiles-plan-grant.sql` (applied 2026-09-07) 🔒

**Verified in production.** `information_schema.column_privileges` was asked
which columns of `profiles` the `authenticated` role may UPDATE. The answer is
twelve, and `plan` is not among them, nor `plan_updated_at`,
`plan_subscription_id` or `customer_portal_url`. Before this, the answer was
every column — which made a Max subscription a `PATCH` any signed-in browser was
entitled to send against its own row.

**What it is for.** It takes the blanket UPDATE privilege off `profiles` for
signed-in users and hands back only the columns a student actually edits — the
username, the avatar, the language, the reminder switch, and the eight
`signup_` columns their own browser writes at sign-up. `plan` is not one of
them, and neither are `plan_updated_at`, `plan_subscription_id` or
`customer_portal_url`. Those stay writable by the Lemon Squeezy webhook, which
signs with the service role and is not touched by any of this.

**Why row-level security is not already enough.** It answers a different
question. The policy on `profiles` decides *which row* a request may write, and
it is correct: a student may write their own. What no policy can say is *which
column*, because a policy's `with_check` sees the row an update would leave
behind and nothing of the row it started from — by the time it looks, "was
`plan` free before?" is not a question the database can still answer. "You may
edit your profile, but not the part of it you paid for" is a column privilege
or it is nothing.

**What was done, and what to do on a fresh database.** Open the Supabase
SQL editor, paste the whole contents of [db/profiles-plan-grant.sql](db/profiles-plan-grant.sql), and press Run. It
should say `Success. No rows returned`. Safe to run twice: revoking a privilege
that is not held and granting one that is are each a no-op. Reversible in one
line — `grant update on profiles to authenticated` puts it back exactly as it
was.

**What to check afterwards.** Run this, which is also in
[PRE-FLIGHT.md](PRE-FLIGHT.md):

```
select column_name, privilege_type
from information_schema.column_privileges
where table_name = 'profiles'
  and grantee = 'authenticated'
  and privilege_type = 'UPDATE'
order by column_name;
```

It should list the twelve columns the file grants and nothing else. An empty
result is the failure that matters: it means the revoke ran and the grant did
not, and every profile save in the app is now refused. So follow it by using
the app — sign in, change your username on `/settings`, reload, and see it
stick. Then the negative, which is the one that actually proves the point:
signed in as a student, `PATCH /rest/v1/profiles?user_id=eq.<their id>` with
`{"plan": "max"}` must come back `403` with `42501`, "permission denied for
column plan", instead of `204`.

**What it does not close.** INSERT. Revoking UPDATE narrows updates and nothing
else, and `saveProfile` in [lib/profile.ts](lib/profile.ts) inserts from the
browser when the row is not there yet — which, for an account that has just
been created, is the ordinary case right up until onboarding saves a username.
A student who inserts their own first profile row can still choose what is on
it. That is the same mechanism aimed at a different statement and it is
deliberately a separate change, because it is a different risk: get the column
list wrong on UPDATE and a settings save fails, get it wrong on INSERT and
nobody can finish signing up at all.

**What keeps the list right.** Not vigilance.
[tests/profiles-plan-grant.test.ts](tests/profiles-plan-grant.test.ts) reads the
granted columns out of the `.sql` and, separately, reads every `saveProfile`
call in the app that is made with the browser's own client, and fails if the two
sets stop being equal — in either direction. A column granted that nothing
writes is the grant drifting back towards the default it replaced; a column
written that is not granted is a save that passes every test here and returns
403 in production, because a test database has no grants on it.

---

<a id="fbclid-retention"></a>

## Done — `db/fbclid-retention.sql` (applied 2026-09-07) 🧹

**Verified in production.** The file was pasted into the SQL editor on
2026-09-07. `public.scrub_fbclid` exists; the three revokes held —
`information_schema.routine_privileges` returns exactly two rows for it,
`postgres` and `service_role`, and none for `anon`, `authenticated` or
`PUBLIC`; and the one-off scrub at the bottom of the file returned `(0, 0)`,
because nothing in the database was yet thirty days old.

**The schedule was the half that was missing, and it is not in the database.**
The last block of the file found no `pg_cron` in `pg_extension` and raised its
notice instead of scheduling anything, which left the clear as a thing that had
happened once rather than a retention policy — and a one-off scrub is stale the
next morning, because the rows written today are the rows that are thirty days
old in a month. Enabling `pg_cron` is a `create extension`, which needs a
privilege the SQL editor's session is not given; the dashboard toggle is the
supported way to grant it, and it was the one thing in this document that could
not be pasted.

So the repeat comes from the app instead. `/api/cron/reminders` already runs
once a day with the service role in its hand — `vercel.json` schedules it at
16:00 UTC — and it now calls `scrub_fbclid()` as its first act, before the walk
over every user that can time out. That placement is deliberate and is held by a
test: a scrub after the walk is a scrub that is skipped on exactly the days the
job is under load, and Vercel Cron records a timeout and a quiet night
identically. The call is the one grantee the revokes left standing, which is why
the same test reads `db/fbclid-retention.sql` and fails if `service_role` is
ever added to that list out of tidiness. See [lib/retention.ts](lib/retention.ts)
and [tests/retention.test.ts](tests/retention.test.ts).

Enabling `pg_cron` later is still fine and changes nothing: the job and the
call do the same idempotent update, and whichever runs first leaves the other
with nothing to clear. The `do $sched$` block at the bottom of the file is left
exactly as it was for that reason.

**What it is for.** `fbclid` is Meta's click id. It arrives on the advert link,
it identifies that click inside Meta's graph rather than inside this app, and it
is stored twice: on every `funnel_events` row written during that visit, and
once on the profile at sign-up. Nothing in the system has ever removed it. This
file clears it wherever it is more than thirty days old, and — where `pg_cron`
is available — schedules itself to keep doing that every night.

**What it does not do, which is most of the point.** It deletes no rows. The
obvious version of this policy is "drop pre-sign-in funnel rows after N days",
and that version was written twice and rejected twice, because those rows are
the denominator of every rate the ad spend is judged on. Deleting them does not
report a smaller funnel, it reports a *better* one — the landings go, the
signups stay, and the conversion rate a budget decision is made on climbs for a
reason nothing in the readout can name. So this clears one column and keeps
everything else: the event, the visitor id, the path, the locale, and our own
`utm_*` tags, which are not a cross-site identifier because we wrote them.

**What you give up.** One thing, precisely. `lib/purchase.ts` rebuilds a `_fbc`
for the Purchase relay out of `profiles.signup_fbclid` when the buyer's cookie
is gone, and after a scrub it cannot do that for a purchase landing more than a
month after the click. Meta would not have attributed that purchase either — the
window closed three weeks earlier — and `signupClick` already resolves to
nothing on every failure and sends the relay without it. The column that answers
"which campaign produced revenue" is `signup_utm_campaign`, and it is untouched:
the report in [db/profile-attribution.sql](db/profile-attribution.sql) never
reads the click id at all.

**Why thirty and not seven.** Seven is when Meta stops attributing. Thirty is
how long the click id is still worth having for the other use the column's own
comment claims — reconciling a purchase against Meta's numbers by hand, while
the campaign is running and being argued about. The function takes an interval,
so `select public.scrub_fbclid(interval '7 days');` is one line away if you want
the stricter policy; the schedule is what states the one we have.

**What to do on a fresh database.** Paste the whole contents of
[db/fbclid-retention.sql](db/fbclid-retention.sql) into the SQL editor and press
Run. The file is written to be run as many times as you like: it recreates the
function, re-applies the revokes, scrubs once, and either schedules itself or
says out loud that it could not. Nothing else is needed — the nightly repeat
comes from the deployed app.

**It was never urgent, which was the danger.** Every other thing this file has
ever asked for was urgent before the first advert. This one has nothing to clear
until there are clicks older than a month, so it could wait — and a month from
now nobody is reading this document. That is the whole reason it stopped being
a thing to remember.

**What to check.** The first of these should come back `0`, and the second
should come back empty:

```
select count(*) from funnel_events
 where fbclid is not null and created_at < now() - interval '30 days';

select grantee, privilege_type from information_schema.routine_privileges
 where routine_name = 'scrub_fbclid' and grantee in ('anon', 'authenticated', 'PUBLIC');
```

If you do enable `pg_cron` later and re-run the file, a third asks whether the
database took the job over: `select jobname, schedule, command from cron.job
where jobname = 'scrub-fbclid';`.

The second is the one worth understanding. A function in `public` is a PostgREST
endpoint, and Postgres grants EXECUTE on a new one to `PUBLIC` — so without the
revokes in the file, `POST /rest/v1/rpc/scrub_fbclid` is a call any browser
carrying the publishable key may make. Row-level security and the column grants
from [db/profiles-plan-grant.sql](db/profiles-plan-grant.sql) mean the damage is
small today; the revoke is there so that it stays small without depending on two
other files not changing. It has been checked: that query returns nothing.

**What this does to the privacy notice — the run was watched, and § 7 now says
it.** The rule this section set for itself was that the sentence goes in after a
production run has been seen doing the scrub and not before, because a privacy
notice promising a scrub nobody has watched run is wrong in the one direction a
privacy notice must never be wrong in. The run was seen: 2026-09-07, **16:51
UTC**, `λ GET /api/cron/reminders` followed by `[reminders-cron] fbclid scrub
cleared 0 funnel_events and 0 profiles`. It fired at :51 rather than :00, which
is why it was watched with a polling loop over the whole hour instead of one
check just after 16:00 — Vercel's cron is scheduled to the hour, not to the
minute, and this project's runtime logs retain about an hour, so a missed window
is not recoverable until the next night.

Zero and zero is the expected reading and will be until early October; what the
line licenses is not the number but the fact that the RPC was reached, that
`service_role` could execute it, and that it returned counts rather than 42501.
Before the silence before 16:51 was read as "hasn't run", the log reader was
checked rather than trusted — a probe request to production was fired and
watched appear in the same log.

§ 7 keeps *"We do not delete those on a fixed schedule today"*, which stays true
because this deletes no rows, and now continues into the exception: the click
identifier an advertisement attached to a visit is erased thirty days after it
was written, from those rows and from any account record carrying it, while the
rows and our own campaign labels stay. One English sentence in the one English
template — `app/privacy/page.tsx` is a single `PRIVACY_HTML` string with no
dictionary keys in it, so the ten-locale rule in [AGENTS.md](AGENTS.md), which is
about `lib/i18n/dictionaries/`, does not reach it.

Where to look, and this needed fixing before it was true: the route reports the
two counts in its JSON, which is the right place for a person who curls the
endpoint by hand — and nobody ever will. The only caller is Vercel Cron, and
Cron keeps the status code and throws the body away. So the run said what it
had cleared to nobody, and a scrub answering 42501 because someone tidied
`service_role` into the revokes looked, from outside, exactly like a scrub with
nothing to clear: a 200 and a silence, both of them. [lib/retention.ts](lib/retention.ts)
now logs the counts on success as well as the message on failure, so the
evidence is a line in the deployment's logs at 16:00 UTC — `fbclid scrub
cleared 0 funnel_events and 0 profiles` is the expected reading for weeks yet,
and it is the appearance of the line rather than the number in it that licenses
the privacy sentence.

---

<a id="language-unset"></a>

## Done — `db/language-unset.sql` (applied 2026-09-07) 🗣

**Verified in production.** After it ran, `select language, count(*) from
profiles group by 1` answered: NULL on sixty-three rows, and `si` on one. The
second check — `en` on an account created before 2026-09-07 — came back `0`, so
nothing is left claiming a language it was never told. The single surviving
non-default value being Sinhala is the point: the one account that had ever said
anything is the exact reader the default was overriding.

**What it is for.** To make "nobody has told us" a thing this database can say.
[db/language.sql](db/language.sql) created `profiles.language` as `not null
default 'en'`, and for its first two months the only writer was the language
picker. A visitor who arrives from an advert on `/try?lang=si`, reads every
screen in Sinhala and signs up has no reason to open a picker that is already
showing them Sinhala — so the column said `en`, put there by nothing, on an
account made entirely in another language.

**What acted on it.** Two things, and the second is the one that surprised me.
The reminder cron sends every retention email in `profiles.language`, so that
account got English. And the language provider treats the profile as the
cross-device preference and adopts it whenever it differs from the local one —
so the same reader, signed in, watched the page flip out of Sinhala a second
after every load, because a column default was outranking the language they had
actually asked for. Neither is visible to anyone testing in English, and the
audience the first campaign is aimed at is the audience it happens to.

**What was done, and what to do on a fresh database.** Open the Supabase
SQL editor, paste the whole contents of [db/language-unset.sql](db/language-unset.sql), and press Run. It drops the
default and the `not null`, and then clears the `en` rows on accounts created
before 2026-09-07 — the deploy that made [app/onboarding/page.tsx](app/onboarding/page.tsx)
write the column, and so the date before which an `en` cannot be evidence of
anything. Safe to run twice. Reversible in three lines, which are at the bottom
of the file along with what reversing it does not restore.

**What it costs, stated plainly.** The rows it clears include the deliberate
English picks made before that date. `en` is the fallback for a NULL at every
reader of this column, so that changes nothing at all for a reader whose browser
is English; it costs one flip to the browser's language for the rarer person who
chose English from a non-English browser, and the provider writes the column
again on their next page view. The alternative was to leave a value that is
provably a default being read as a choice, which is the defect.

**What to check afterwards.**

```
select language, count(*) from profiles group by 1 order by 2 desc;

select count(*) from profiles
 where language = 'en' and created_at < date '2026-09-07';
```

The second should be `0`. The first is worth reading rather than glancing at: a
row of NULLs is the honest state of accounts nobody has asked, and it should
shrink on its own as those readers come back, because the provider now fills the
column in the moment it finds it empty.

**Why it went first.** Unlike the retention scrub, this had work to do the day
it ran, and every day it waited was another Sinhala reader being told, by their
own inbox and by the page under their hands, that this product is in English. It
is done; the paragraph is kept because the reasoning is the record.

---

<a id="invite-owner"></a>

## Done — `db/invite-owner.sql` (applied 2026-08-24) 🔒

**What it is for.** Sharing a pack works by an invite link. The owner opens the
share panel, the app writes a row holding a random token, and whoever opens
that link can join and read the pack.

The rule the database was given for writing that row was "the row has to say
*you* created it". That is not the same as "the pack has to be yours" — and the
row names the pack. So somebody signed in could have written an invite to a
pack that was never theirs, sent themselves the link, and joined. Pack ids are
just numbers 1, 2, 3, so there was nothing to guess. The owner couldn't undo it
either: **Cancel this link** only removes links that owner made.

**Nothing was ever exposed.** Joining a pack only happens through one piece of
server code, and that code checks that the invite was made by the pack's owner
and treats anything else as a dead link. This migration added the same rule one
layer down, in the database, so the bogus row can't be written in the first
place. Two locks instead of one.

**Done.** [db/invite-owner.sql](db/invite-owner.sql) was pasted into the Supabase
SQL editor and run against production, which answered `Success. No rows
returned`. It is safe to run again if a database is ever rebuilt from this
file.

**Where else it lives.** `db/invite-tokens.sql` — the file a brand new database
would be set up from — now carries the same rule, so this one is only for the
project that already ran the old version. That is yours.

---

<a id="friends-owner"></a>

## Done — `db/friends-owner.sql` (applied 2026-08-24) ❗

**What it is for.** The friends list works by a row naming two people: the one
who sent the request and the one who was asked. The rules the database was given
for writing those rows were made in the Supabase dashboard and had never been
copied into this repo, so nothing here could check them. Read back off the live
project, one of them turned out to say "you may write this row as long as you
are *on* it" — either side.

Being on a row you are writing yourself is not much of a test. The key the app
signs in with is public by design; it sits in the JavaScript any visitor can
read. So anyone signed in could have written a row naming themselves as the
person *asked* and anybody at all as the person asking, and come out the other
side as that person's friend, already accepted, without them ever seeing a
request. Afterwards it is invisible: a row in that shape is exactly what a
genuine request they accepted leaves behind, so nothing on the friends screen
could tell the difference, and there is no button to undo something you were
never told about.

What that is worth is the leaderboard, which is friends-only: their XP, how many
packs they have, their username and their avatar — and their name on the
stranger's own board. The same rule also let the sender of a pending request
accept it themselves, and let either person on a row quietly point it at
somebody else.

**This one was not a second lock.** The invite migration above is a spare for a
door the code already shuts. This one isn't: friend rows are written straight
from the browser, so the database's own rule is the only thing standing there.
Until it ran, the hole was open — which is why it is the one thing on this
list that was urgent.

**Done.** [db/friends-owner.sql](db/friends-owner.sql) was pasted into the
Supabase SQL editor and run against production on 2026-08-24, which answered
`Success. No rows returned`. The rules it replaced are quoted at the top of the
file if they ever have to be put back.

**What was checked afterwards.** `/friends` looks exactly as it did — reading
your friendships and removing one are both untouched on purpose — and adding a
friend and accepting a request both still work. Those four are what the
migration is careful *not* to change, and they are the only way to tell it apart
from one that shut too much.

**Where else it lives.** Nowhere. `db/` has never held a policy file for this
table, which is the whole reason a weak rule sat unread for as long as it did.
This file is now the record of what the rules are, and `tests/friends-owner.test.ts`
reads it and fails if a second file starts disagreeing with it.

---

<a id="lang-links"></a>

## Posting a link in someone's own language

Add `?lang=` to any Stydra URL and the page opens in that language, from the
first paint, and stays there for the rest of the visit:

    https://stydra.xyz/?lang=si          Sinhala
    https://stydra.xyz/try?lang=hi       Hindi, straight into the free demo
    https://stydra.xyz/?lang=es          Spanish

Codes: `en es fr pt de hi zh ja ko si`.

This exists because auto-detection can't do it. It reads the browser's
language, which is the language of the phone rather than of the person holding
it — and an English-configured phone is completely normal for someone who reads
Sinhala or Hindi. So the translated dictionaries were being hidden from
exactly the readers they were written for, who would have had to find the
picker inside the app to discover it speaks their language, on a landing page
they'd already decided to leave.

Use it in a bio link, a caption, or anywhere the audience is known. An unknown
code (`?lang=xx`) is ignored rather than forcing English, so a typo costs
nothing, and the language a visitor picks themselves still wins afterwards.

---

<a id="pack-members-unique"></a>

## Done — `db/pack-members-unique.sql` (applied 2026-08-06, corrected and re-run) 🧹

Run, and confirmed: `select indexname from pg_indexes where tablename =
'pack_members'` now returns one row, `pack_members_pack_id_user_id_key`. This
section is kept because the file was wrong once and a fresh database still has
to be told what happened.

**The file changed under you.** The version run first was written from a wrong
reading, and the version in the repo undoes part of it.

The claim was that nothing in the database stopped a person being added to a
pack twice. That was false. `pack_members` was created in the Supabase dashboard
with `unique (pack_id, user_id)` on it, and that constraint —
`pack_members_pack_id_user_id_key` — has been enforcing one row per member the
whole time. The reason it looked missing is that `db/` had no record of it: the
table's original definition lives in the dashboard, not in this repo, and a key
that isn't written down anywhere is one nothing can check.

So the first version of this file added a *second* unique index on the same two
columns. It enforces nothing the first one didn't, and every join now writes two
identical B-trees instead of one. Small, but pure waste. **The rewritten file
drops it** — that `drop index` is the only statement in it that changes this
database.

**What was right about the original reading, and stays.** The join handler
([app/api/invite/[token]/route.ts](app/api/invite/[token]/route.ts)) catches the
database's "that already exists" error and treats it as *they were already in
the pack, fine*. That branch is correct and it does fire — it always has. And
four places still de-duplicate `pack_members` rows as they read them: the roster
builder, the invite page's already-a-member check, the dashboard and the profile
page. Given the constraint, none of them can ever have anything to do. They are
belt-and-braces, not the load-bearing workarounds they were described as.

**What the file is for now.** Writing the key down where the repo can see it. It
declares the constraint only if a database somehow lacks it — a fresh project
stood up from `db/` alone — and does nothing on this one.
`tests/db-unique-indexes.test.ts` reads it back against the app, so a key on the
wrong table or the wrong column fails in the suite rather than in six months.

**How it was confirmed.** This came back with one row, not two:

```
select indexname from pg_indexes
  where tablename = 'pack_members' and indexdef like '%pack_id, user_id%';
```

---

<a id="then-deploy"></a>

## Done — the deploy (2026-08-06)

This was the gate everything else sat behind. The branch was deployed from the
working directory and aliased to `https://stydra.xyz`:

```bash
npx vercel --prod --scope brandonyoo123
```

`--scope` is not optional, though it used to be. The `orgId` in
`.vercel/project.json` is `team_w24OdZBvKqyk40kmbxsFLvzp`, and the account this
machine is logged in as belongs to `brandonyoo123` — so a bare `npx vercel
--prod` answers with `"reason": "deploy_failed", "message": "Not authorized"`,
which reads like a login problem and isn't one. `npx vercel whoami` and `npx
vercel project ls` both work; only the deploy fails. Naming the scope
explicitly skips the stale id.

`main` was deliberately not merged first — that deploys the working directory as
it stands. If you'd rather the two agree, merge `feat/conversion-funnel` into
`main` and push; Vercel builds `main` on its own and the result is the same
bundle.

**Checked against the live site on 2026-08-06**, after all eight migrations had
been applied — which is the point of re-checking, since two of them enable
row-level security on tables the app reads:

| Check | Result |
| --- | --- |
| The landing page | Renders in full, no console errors |
| `/try` | Renders, no console errors |
| `/auth` | The *Continue with Google* button is there — so the `NEXT_PUBLIC_*` flag really did make it into this build |
| `/invite/<a token that isn't one>` | "Invalid invite", from `/api/invite/…` answering 404 — the new server route, live and behaving |
| `/vs/turbolearn` | Renders, comparison and FAQ present |
| `/try` at 375px | No horizontal scroll (`scrollWidth === clientWidth`) |

**Not checked, and why:** nobody has clicked *Build my flashcards* or completed
a Google sign-in end to end. Both cost something real — the first spends
Anthropic tokens against a demo whose daily budget is shared with every visitor,
and the second needs your Google password, which is yours to type. They are the
two worth doing yourself in a private window.

`/try` needs nothing further in configuration: `anon_try_usage` exists, and
`SUPABASE_SERVICE_ROLE_KEY` and `ANON_IP_SALT` are both set in Production.

`db/invite-tokens.sql` was run after this deploy rather than before, for the
reason its own header gives: run early, it breaks the *old* bundle's direct read
of `pack_invites` — which only turns a broken invite page into a differently
broken one, so nothing working would have regressed, but there was no reason to.

---

## Done — `db/invite-tokens.sql` (applied 2026-08-06) 🔒

**Why:** I checked what the publishable key can read on the live project. That
key ships inside the JavaScript bundle, so "what it can read" means "what any
visitor can read". `packs` is properly locked down — it answers `[]`. But:

```
GET /rest/v1/pack_invites?select=*   →   every row, tokens included
```

Two rows today. Both have since expired, but the read is still open: anyone
can list every invite token in the project and walk into any pack whose link is
still live, without having been sent one.

The same query found the other half of the problem: the invite page embedded
`packs(title, flashcards, user_id)` in that read, and the pack came back **null**
— because a pack is readable by its owner and its members, and someone opening
an invite is neither yet. So every invitee got a broken page. **The invite
feature has never worked from the outside**, for anyone, since it was written.

**What changed in the code:** invites are resolved on the server now
([app/api/invite/[token]/route.ts](app/api/invite/[token]/route.ts)). The route
looks the token up with the service key, hands the page a title and a card count
— never the cards — and inserts the membership itself after checking the token.
The browser never touches `pack_invites` again.

That also closes a second hole nobody could see: the browser used to insert its
own `pack_members` row, naming whatever `pack_id` it liked. The token was
decoration. Nothing in the database ever asked where the invite came from.

**Order matters.** Deploy first, run this second. Until the new bundle is live,
the browser still reads `pack_invites` directly and this file will make it say
"invalid link" instead — which is a change from a broken page to a different
broken page, so nothing working regresses either way.

**Where:** Supabase dashboard → SQL Editor → New query.
**What:** paste [db/invite-tokens.sql](db/invite-tokens.sql) and Run. Idempotent.

**Verify** — this should come back empty afterwards:

```sql
select policyname, cmd from pg_policies where tablename = 'pack_members' and cmd in ('INSERT', 'ALL');
```

And the leak itself, from a shell (fill in your own project URL and the
publishable key from Vercel) — it should print `[]`:

```bash
curl -s "$SUPABASE_URL/rest/v1/pack_invites?select=token" -H "apikey: $PUBLISHABLE_KEY" -H "Authorization: Bearer $PUBLISHABLE_KEY"
```

**One thing to know:** the two tokens that are already out there stay valid.
They're in the table, and this only stops *new* people discovering them. If you
want them dead, delete the rows — you can, the new policy lets an owner delete
their own invites:

```sql
delete from pack_invites where expires_at < now();
```

---

## Done — `db/profiles-unique.sql` (applied 2026-08-06) ❗

**Why:** this is the only item here that can cost you money you've already been
paid. `profiles` had no unique constraint on `user_id`, and four places create a
profile row with the same check-then-insert. Two of them overlapping — buying Pro
while the profile page is open is enough — leaves the account with two rows.

A second row silently voids the subscription. Every plan read in the app is
`.single()`, and PostgREST answers `.single()` with `PGRST116` when *more than
one* row matches — the same code it uses for *no* rows. So the account reads as
having no profile at all:

- the Lemon Squeezy webhook returns 500, Lemon Squeezy retries, the retry fails
  the same way, and **the purchase is never applied**;
- the server refuses paid features;
- every page shows the paywall.

The customer paid, got nothing, and there is no error anywhere saying why. The
code shipped alongside this is race-safe *because of* the index this creates —
which is why this one went first, and why the section is kept: what follows is
what was run, and what to run again if the index is ever lost.

**Where:** Supabase dashboard → your project → **SQL Editor** → New query.

**What:** paste the contents of [db/profiles-unique.sql](db/profiles-unique.sql)
and Run. It's idempotent. It dedupes any rows that already exist, keeping the one
on the strongest plan — a merge can never demote someone who paid.

If the editor re-indents the pasted file the way it did with `anon-try.sql`, this
compacted form is identical:

```sql
begin; with ranked as (select id, row_number() over (partition by user_id order by case plan when 'max' then 0 when 'pro' then 1 else 2 end, (username is not null and username <> '') desc, (avatar_url is not null and avatar_url <> '') desc, (customer_portal_url is not null) desc, created_at asc, id asc) as rn from profiles) delete from profiles p using ranked r where p.id = r.id and r.rn > 1; create unique index if not exists profiles_user_id_key on profiles (user_id); commit;
```

**Verify:** this should come back with no rows.

```sql
select user_id, count(*) from profiles group by user_id having count(*) > 1;
```

**If it fails** with a unique-violation on `profiles_user_id_key`, the dedupe and
the index ran out of order — re-run the file whole; the `begin`/`commit` keeps
them together.

---

## Done — `db/plan-updated-at.sql` (applied 2026-08-06) ❗

**Why:** Lemon Squeezy retries a delivery that failed by re-sending the payload
it already sent — not a fresh look at the subscription. The webhook applied
whatever arrived, in arrival order, with nothing to say an earlier state had
been overtaken:

1. A subscription expires. Lemon Squeezy sends `subscription_expired`.
2. Our handler answers 500 — a Supabase blip, or a variant renamed past
   "Pro"/"Max", which the webhook answers 500 on purpose.
3. The student resubscribes. The new subscription lands, and their profile
   correctly says `pro`.
4. Lemon Squeezy retries step 1. It still says "expired".
5. The profile says `free`. They are paying you and have free-tier limits, on
   every screen at once, until the next renewal event weeks later.

An exact re-delivery of a *successful* event does the same thing more quietly,
and Lemon Squeezy makes no at-most-once promise.

The column is a watermark: each event carries its own `updated_at`, and the
webhook now writes a plan only when that beats the one already recorded. The
comparison rides along in the `UPDATE`'s own filter, so two deliveries in flight
can't both decide they're the newer one.

**Where:** Supabase dashboard → your project → **SQL Editor** → New query.

**What:** paste [db/plan-updated-at.sql](db/plan-updated-at.sql) and Run. It's
idempotent and reversible — one nullable column, no data touched. Compacted, in
case the editor re-indents it:

```sql
alter table profiles add column if not exists plan_updated_at timestamptz;
```

**Verify:** the column exists, and starts out null everywhere.

```sql
select plan, plan_updated_at, count(*) from profiles group by 1, 2;
```

Null means "no subscription event has been applied to this row yet", which every
event beats. That's deliberate: backfilling a real time would be inventing one,
and backfilling `now()` would make the next legitimate renewal look stale.

**If you don't run it:** nothing breaks. The webhook notices the column is
missing, writes the plan the old unconditional way, and logs a line naming this
file — so deploying ahead of the SQL is safe, it just leaves the hole open.

---

## Done — `db/plan-subscription.sql` (applied 2026-08-06) ❗

**Why:** the watermark in (4) orders events *within one subscription*. It is
exactly the wrong rule across two — and a student ends up with two by doing
something completely ordinary:

1. They are on Pro. Call it subscription A.
2. They hit a Max feature and buy Max from the upgrade wall. That's a fresh
   checkout, so Lemon Squeezy creates subscription B. B's event is the newest
   thing on the row, so it applies: `plan = max`. Correct so far.
3. They cancel Pro, because nobody wants to pay for two.
4. A's grace period ends. `subscription_expired` arrives for A carrying a
   timestamp genuinely *later* than B's creation — because it happened later.
5. It clears the watermark, and a Max customer is set to free. Nothing corrects
   it until B renews, weeks later.

A renewal does the same thing more quietly. A merely renewing sends
`subscription_updated`, active, Pro variant — and demotes a Max customer a tier
without anyone having cancelled anything.

Time can't tell those apart, because time isn't what's wrong: the event is about
a subscription that is no longer the one paying for this account. So the column
records *which* subscription granted the plan, and the webhook refuses an event
from a different one when applying it would take the plan **down**. An event
granting the same tier or better is never checked and takes over the record, so
an upgrade is never stuck behind the subscription it's replacing.

**Where:** Supabase dashboard → your project → **SQL Editor** → New query.

**What:** paste [db/plan-subscription.sql](db/plan-subscription.sql) and Run.
Idempotent and reversible — one nullable column, no data touched. Compacted, in
case the editor re-indents it:

```sql
alter table profiles add column if not exists plan_subscription_id text;
```

**Verify:** the column exists, and starts out null everywhere.

```sql
select plan, plan_subscription_id, count(*) from profiles group by 1, 2;
```

Null means "we don't know which subscription this plan came from", which is true
of every row today and of any plan you set by hand. Null lets a downgrade
through on purpose — refusing one would keep cancelled accounts on a paid tier
forever, and there's nothing to backfill from: the id was never stored.

**If you don't run it:** nothing breaks. The webhook notices the column is
missing, falls back to the watermark alone, and logs a line naming this file.

---

<a id="google-signin"></a>

## Done — Google sign-in (✅ LIVE, spare secret deleted 2026-08-06)

You enabled 2-Step Verification, created the OAuth client, and put the real
client ID and secret into the Supabase Google provider. The secret was moved by
clipboard so its value never passed through me as text.

`NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true` is set in Production (confirmed
2026-07-28). `NEXT_PUBLIC_*` values are inlined at build time, so the button
appears with the next deploy and not before —
[app/auth/page.tsx:27](app/auth/page.tsx:27).

That deploy has happened, and the button is on the live `/auth`.

**The consent screen was checked and it is right** — it says *Stydra*, with
`stydra.xyz` as the authorized domain. That was the worry worth having: had the
OAuth client landed in the `followupai` GCP project instead, sign-in would still
have worked, but every student would have seen another product's name at the
moment they were deciding whether to trust yours.

**The spare client secret is gone.** The one ending `WahB` was deleted on
2026-08-06, leaving one live secret for the *Stydra Web* client — the one
actually in use. Two secrets for one client meant a second key that could leak
and bought nothing, and Google allows at most two, so the spare was also
occupying the slot a rotation would need. If sign-in ever has to be rotated,
there is now room to mint the replacement before revoking the old one.

Nobody has completed the sign-in flow end to end. Worth doing once in a private
window — you should land back on the dashboard, signed in.

**URL Configuration was already correct** — Site URL `https://stydra.xyz`,
redirect URLs `https://stydra.xyz/**` and `http://localhost:3000/**`.

**Leave those redirect URLs alone.** Two things now depend on the wildcard: the
Google button's `redirectTo`, and the email confirmation link, which points at
`/claim` so a visitor who signed up to save a demo pack actually gets it. Take
the wildcard out and Supabase doesn't error — it quietly sends people to the
Site URL instead, and the pack they came for sits unclaimed until it expires.

---

## Done — `db/feedback.sql` (applied 2026-08-06)

[db/feedback.sql](db/feedback.sql) was pasted into the Supabase SQL editor and
run. Idempotent, so running it again costs nothing.

The `feedback` table already existed — /feedback had been writing to it — but
nothing in the repo recorded its columns or its row-level security, so there was
no way to tell whether an insert from a signed-out visitor was actually allowed.
If it hadn't been, the student would see "Couldn't send that" and you'd never
learn the report existed. This file states the insert policy explicitly and
leaves an existing table's columns alone, so that question is now answered in
writing rather than by hoping.

One thing it can't do for you: if the table already exists, `create table if
not exists` skips it, so a missing `on delete set null` on `user_id` stays
missing. Worth a look in the table editor — it decides whether deleting an
account anonymises the bug reports that account sent or leaves them pointing at
a user who is gone.

---

## Done — `db/one-row-per-key.sql` (applied 2026-08-06)

Same idea as step 3, for the three other tables that store one row per key with
nothing in the schema saying so: `exam_dates` (one date per user per pack),
`study_sessions` (one row per user per day), and `card_progress` (one row per
user per card).

This one is **hardening, not a fix**. The app code no longer creates duplicates
on its own, so the only remaining window is two tabs racing within the same
instant — which for `card_progress` is the widest of the three, since the daily
review draws from every pack and can hold the same card open as a pack page.
The screens now de-duplicate on the way out, so a duplicate that already exists
is no longer one card counted twice on the "due" badge and asked twice in the
session it opens. Run step 3 first — that one is a live bug; this one is
insurance.

Same place, same method: paste [db/one-row-per-key.sql](db/one-row-per-key.sql)
into the SQL Editor and Run. Idempotent.

**Verify:** all three should come back with no rows.

```sql
select user_id, pack_id, count(*) from exam_dates group by user_id, pack_id having count(*) > 1;
```

```sql
select user_id, studied_at, count(*) from study_sessions group by user_id, studied_at having count(*) > 1;
```

```sql
select user_id, pack_id, card_index, count(*) from card_progress group by user_id, pack_id, card_index having count(*) > 1;
```

If any of them *does* return rows before you run it, that's worth a look first —
`exam_dates` has no "written at" column, so the file keeps the later exam date,
and `card_progress` keeps the row that brings the card back soonest. Both are
guesses about what you meant rather than records of it.

---

<a id="pack-source-text"></a>

## Optional — `db/pack-source-text.sql` (nothing is waiting on it)

**Safe to run at any time, including right now, including twice.** It is one
`add column if not exists` on `packs`, it takes no lock worth the name, it
changes no policy and it breaks nothing if you never run it. It is not numbered
because no deploy and no feature is blocked on it.

**What it is for.** A student pastes a lecture, `/api/generate` turns it into a
title, a study guide, a dozen key concepts and some flashcards, and the lecture
itself is dropped — the browser held it in a textarea and the textarea went with
the tab. So `/api/quiz` writes ten questions about ten cards, and the tutor
answers "what did the lecture say about X" out of what it knows about X in
general. The cards are a lossy summary by construction: one idea per card, and
the reason anybody pastes six thousand words is that there were more ideas in
them than fit on cards. With this column both read the document instead.

**What to paste.** The whole of
[db/pack-source-text.sql](db/pack-source-text.sql), which is this plus a
schema-cache reload and a verify query:

```sql
alter table public.packs add column if not exists source_text text;
```

**Why the app does not need it.** `lib/pack-source.ts` asks for the column,
recognises the one error that means "no such column" — `42703`, or `PGRST204`
from PostgREST's cached schema — remembers it for the life of the process and
falls back to the behaviour the app has today. On a database without the column
that costs one failed request per serverless instance and per browser tab, then
nothing: no retries, no console line per request, and no word of it on screen.
There is no new UI, no new error copy and no new dictionary key, because there
is nothing for a student to be told.

**The one thing to know before you decide when.** Packs that already exist gain
nothing. The text was never stored, so there is nothing to backfill — a pack
made before this runs reads as "no source notes", which is the same answer as
"no column", which is the quiz and the tutor exactly as they work now. Only
packs saved *after* it carry their notes. That is the argument for running it
early rather than carefully: the sooner it is there, the more packs have a
document behind them.

**How to check.** Straight after, every row is null and that is correct:

```sql
select count(*) as packs, count(source_text) as with_notes from public.packs;
```

Build one pack from `/upload` or `/notes` and run it again — `with_notes` should
be 1. If it stays 0, either the deploy carrying `lib/pack-source.ts` has not
landed yet or PostgREST is still serving its old schema; `notify pgrst, 'reload
schema';` is at the bottom of the file for the second case.

**To undo it.** `alter table public.packs drop column source_text;`. The app
goes back to the probe-and-fall-back path on its own, with no deploy.

---

## Done — `db/pack-card-count.sql` (applied 2026-08-06)

Four places in the app show a number of cards and nothing else: the dashboard's
shared-pack list, `/knowledge`, the `/quiz` picker, and the leaderboard. Until
this file is run, all four get that number by downloading every card of every
pack and calling `.length` on the array. A pack is a few hundred KB of question
and answer text; a student with thirty packs pays that to see thirty numbers,
and the leaderboard pays it for *every friend's every pack*, on the service-role
key, on one request.

This adds a stored generated column, `packs.card_count`, so the count is a
number Postgres already has:

```sql
case when jsonb_typeof(flashcards) = 'array'
     then jsonb_array_length(flashcards)
     else 0 end
```

That `else 0` is deliberate and it matches `storedCardCount` in
`lib/pack-shape.ts` exactly — a null column, a JSON null, an object and a string
that happens to hold JSON all count zero rather than throwing. The count means
the same thing on both sides of this migration, which is what makes it safe to
run whenever you like.

**Nothing breaks if you never run it.** Every one of those four reads asks for
`card_count` first, and the one error that means "no such column" (`42703`, or
`PGRST204` from PostgREST's schema cache) makes it fall back to the cards and
remember not to ask again — see `lib/pack-counts.ts`. On a database without the
column that costs one failed request per serverless instance, then nothing.

Same place, same method: paste
[db/pack-card-count.sql](db/pack-card-count.sql) into the SQL Editor and Run.
Idempotent, and it reads `pg_attribute` first to find out whether your
`flashcards` column is `json` or `jsonb` rather than assuming — the function
names differ and the wrong guess is a syntax error.

**Verify:**

```sql
select id, card_count, jsonb_array_length(flashcards) from public.packs limit 5;
```

Both numbers should agree on every row. If `flashcards` turns out to be `json`
rather than `jsonb`, use `json_array_length` in that query instead.

---

## Done — `db/api-usage-index.sql` (applied 2026-08-06)

Every request that spends money asks the same question before it starts: how
many times has this account called this route, in the last minute and so far
this month. That is three predicates against `api_usage` —

```sql
where user_id = $1 and route = $2 and created_at >= $3
```

— and there is no index for it. The table gains a row per API call and nothing
ever removes one, so each of those counts reads all of it, before any of the
work starts, getting slower for the life of the product.

On its own that would be a performance note. What puts it in this list is *how
the limiter fails*. It fails **open**, deliberately — a limiter that breaks must
not stop a paying customer working. So the day those counts get slow enough to
hit a statement timeout, nothing starts refusing anybody: the limiter quietly
stops limiting and goes on answering "under the limit". Nothing in the product
looks wrong. The Anthropic invoice is the first sign.

One index answers all of it, and the column order is the whole of it:

```sql
create index if not exists api_usage_user_route_time_idx
  on public.api_usage (user_id, route, created_at);
```

The two equality columns first and the time column last, because that is the
only order a btree can use all three in — with `created_at` in front, the scan
starts at a moment and every row after it has to be checked for the route by
hand, which on this table is most of them. The refund path reads the same three
predicates and then takes the newest row, which this index serves read
backwards, so there is no second one here.

**Nothing breaks if you never run it.** The counts are right either way; they
just cost the whole table to arrive at. This is the one item in this list that
gets *more* expensive the longer it waits, because the thing it scans is the
table that grows every time anybody uses the app.

Same place, same method: paste
[db/api-usage-index.sql](db/api-usage-index.sql) into the SQL Editor and Run.
Idempotent, and it checks the table is there first rather than failing on the
name — a missing table and a missing index read the same in that editor, and
only one of them means "run something else first".

**Verify:**

```sql
explain analyze
select count(*) from public.api_usage
where user_id = '00000000-0000-0000-0000-000000000000'
  and route = 'generate'
  and created_at >= date_trunc('month', now() at time zone 'utc');
```

"Index Only Scan using api_usage_user_route_time_idx" is the answer. "Seq Scan"
means this hasn't run.

---

## Already done: `db/anon-try.sql`

Run on project `mequqarkyuqtqfeqxiva` (Stydra) on 2026-07-27. Verified after the
fact:

| relname | rls_on | policies | indexes |
| --- | --- | --- | --- |
| `anon_try_usage` | `true` | 0 | 3 |

0 policies with RLS on is the intended state — the publishable key can't read or
write the table at all; only the service role reaches it, server-side. 3 indexes =
the primary key plus the two the script creates.

The statements were run compacted onto one line each (identical semantics, minus
the SQL comments) because the dashboard's Monaco editor re-indents pasted
multi-line SQL. `db/anon-try.sql` remains the source of truth and is idempotent,
so re-running the file changes nothing.

<details>
<summary>Original instructions (kept for reference)</summary>

### Run `db/anon-try.sql` in Supabase

**Why:** `/try` is the no-signup demo — the highest-intent entry point on the site.
It's the only unauthenticated route that spends Anthropic tokens, so it refuses to
run until it can count attempts. No table → every visitor sees
*"The demo is temporarily unavailable."*

**Where:** Supabase dashboard → your project → **SQL Editor** → New query.

**What:** paste the whole contents of [db/anon-try.sql](db/anon-try.sql) and Run.

It's idempotent (`create table if not exists`), so running it twice is harmless.
It creates `anon_try_usage` with RLS on and **no** policies — deliberate: only the
server's service role touches it. It stores a salted SHA-256 hash of the IP, never
a raw IP.

**Verify:** open `https://stydra.xyz/try`, click *Use sample notes*, then *Build my
flashcards*. You should get real flashcards, not the unavailable message.

</details>

---

<a id="no-trial"></a>

## Do not switch on: the free trial in Lemon Squeezy

**This section used to say the opposite.** Until 2026-08-24 the pricing copy sold
Pro and Max on a 7-day free trial, and this document told you to enable that
trial on both variants. The trial was then removed from the product: `TRIAL_DAYS`
in [lib/plan.ts](lib/plan.ts) is all zeros, the `proTrial` / `maxTrial` badges are
gone from all ten dictionaries, and no sentence anywhere on the site offers one.
The instructions are kept here, inverted, because a removed feature that leaves no
note behind is a feature somebody turns back on.

**Leave "Has a free trial" OFF on both variants.** If it is already on, turn it
off before the first advert runs, and check it in the dashboard rather than
assuming — this is the one setting in the store that can take money off the table
without erroring anywhere.

**What breaks if it is on.** Lemon Squeezy sends the subscription with status
`on_trial`. `LIVE` in [lib/subscription.ts](lib/subscription.ts) lists exactly
`active` and `past_due`; `on_trial` is deliberately absent, so the payload falls
through to the "keep" branch and the account's plan is **left alone rather than
granted**. The buyer completes checkout, sees no charge and no Pro, and the only
paying path in the funnel fails silently on the person furthest down it. Nothing
logs an error, because nothing went wrong — the app was told about a state its own
checkout cannot produce, and correctly refused to guess.

That both-ways contract is held by `tests/trial-contract.test.ts`: it reads
`TRIAL_DAYS` and the `LIVE` list and fails if either side moves without the other.
So reintroducing a trial is a code change and a copy change, not a dashboard
switch. Doing it in the dashboard alone is the failure above.

**Still true, and still worth knowing** — Pro and Max are two variants of a single
product, matched to the checkout links in [lib/checkout.ts](lib/checkout.ts):

| Plan | Checkout link ends with |
| --- | --- |
| Pro | `863b1269-a3fc-429b-8c0d-90c2b0049fc5` |
| Max | `45142fc4-e687-4842-aafb-43ed379d5d96` |

Leave the variant **names** containing the words "Pro" and "Max". The webhook maps
plans by matching those words in `variant_name`
([app/api/webhooks/lemonsqueezy/route.ts:22](app/api/webhooks/lemonsqueezy/route.ts:22)),
so renaming Pro to something like "Standard" would silently stop granting plans —
the same shape of failure as the trial, and the same absence of an error.

**Verify:** open a checkout link in a private window. It should ask for payment
today, name the price from [lib/plan.ts](lib/plan.ts), and say nothing about a
trial or a free period.

---

## Already done: environment variables in Vercel

I compared every `process.env.*` read in the codebase against what's set. The
list below is that comparison as it stood when it was made; the variables added
since — `ANON_COOKIE_SECRET`, the Meta pixel id and the CAPI token among them —
are recorded with their dates and their live checks in [RESUME.md](RESUME.md)
and [META-ADS-RUNBOOK.md](META-ADS-RUNBOOK.md), which are the two files kept
current on that. `npx vercel env ls` is the answer that cannot go stale.

State when this was written:

**Already set in Production:** `ANTHROPIC_API_KEY`, `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
`LEMONSQUEEZY_WEBHOOK_SECRET`, `SUPADATA_API_KEY`, `RESEND_API_KEY`,
`REMINDERS_FROM`, `CRON_SECRET`, **`ANON_IP_SALT`** (added 2026-07-27).

`ANON_IP_SALT` was generated with `openssl rand -hex 32` and added via
`vercel env add` so it never passed through a browser field. Vercel stores it as
Sensitive; nothing needs to read it back. It takes effect on your next deploy —
until then `/api/try` uses the in-repo fallback salt.

### Still open (optional)

| Variable | Why | Priority |
| --- | --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` **for Preview** | Currently Production-only, so `/try` and share pages are dead on preview deployments. Only matters if you test on preview URLs. I left this alone deliberately — it means copying an existing secret around, which is yours to do. | Optional |
| `NEXT_PUBLIC_APP_URL` | Only used for links in reminder emails ([lib/reminders.ts:17](lib/reminders.ts:17)), and it already falls back to `https://stydra.xyz`. Nothing to do. | Skip |
| `REMINDER_NOPACK` | Kill switch for the reminder cron's third message, the once-ever nudge to an account that signed up and never built a pack. Set it to `0` to send none of them. Unset means on, which is the intent — but it is the only cold mail this app sends, and stydra.xyz's delivery reputation is the reason you might not want it. | Optional |

### Local development

Your `.env.local` only has `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY`,
`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. That's why
`/try` returns 503 on localhost even with `anon_try_usage` created — it can't
reach the metering
table without the service key. Add `SUPABASE_SERVICE_ROLE_KEY` to `.env.local`
(Supabase → Settings → API → `service_role`) if you want to test `/try` locally.
**Never** put that key in any `NEXT_PUBLIC_*` variable or client component.

---

## A decision that is yours: which model builds the packs

Not a bug, and nothing is waiting on it. It's a line about money, so I didn't
touch it.

Until now the model name was written out thirteen times, once in the body of each
call to Anthropic. Both names now live in one place,
[lib/ai-error.ts](lib/ai-error.ts):

- `AI_MODEL` — `claude-haiku-4-5-20251001`, used by twelve of the thirteen calls:
  the tutor, the quiz, grading, the deep dive, the podcast, the photo solver, the
  study plan, the free demo, the reminder emails and the vision transcription.
  Current, cheap, right for all of it.
- `AI_GENERATE_MODEL` — `claude-sonnet-4-6`, used by exactly one route,
  [app/api/generate](app/api/generate/route.ts): building a whole study pack out
  of a student's own material. This is the most expensive call the app makes and
  the only one that has to be.

**`claude-sonnet-4-6` is a previous generation.** `claude-sonnet-5` is the
current one, and pack quality is what students judge the product on — it is the
first thing they see and the whole basis of "better than TurboLearn". So the
obvious move is to switch. I looked at what that actually takes, and it is worth
writing down, because an earlier version of this section called it a one-word
edit on line 60 and that was wrong.

**It is not a one-word edit.** The generate route never passes a `thinking`
setting. On 4.6 that means thinking is off. On Sonnet 5 an omitted `thinking`
runs *adaptive* — the model decides — and `max_tokens` caps thinking and answer
text **together**. That route streams flashcards under a fixed `max_tokens`
budget, so on a long pack the thinking could eat the budget and the pack would
stop mid-card. Keeping today's behaviour means sending
`thinking: {type: "disabled"}` alongside the new model ID, not just the ID.

**Price is no longer the objection (corrected 2026-09-25).** An earlier version
of this section said Sonnet 5's $2/$10 launch price ended on 2026-08-31, that it
would then list at $3/$15 like 4.6, and that because its tokenizer spends more
tokens on the same text, a pack would cost about 30% more from 1 September. The
rise did not happen: Anthropic's pricing page, re-read on 2026-09-25, lists
$2/$10 as Sonnet 5's standard price. It does still spend more tokens (about
1.5× in English, close to 1× in Chinese or Sinhala), but at two-thirds of 4.6's
price per token the measured cost per pack was **0.87×** 4.6's in English,
**0.72×** in Chinese and **0.64×** in Sinhala. Sonnet 5 is cheaper, not dearer.

**Quality and speed are the objection.** A live A/B on 2026-09-25 ran both
models on the same notes, and Sonnet 5 failed it:
- It made too few cards: 22 of the 25 asked in English and 23 of 25 in Sinhala.
- Its first Sinhala card took 127 s, against 96 s on 4.6.
- It cut a Max pack off at the 12,000-token ceiling after 106 s.

That was one call per language, so it is noisy. But a student sees every one of
those misses.

There's a smaller third thing: the per-language cost multipliers in
[lib/i18n/content-language.ts](lib/i18n/content-language.ts) were measured
against the old tokenizer. The twelve Haiku routes share them, and on Sonnet 5
they would only overstate the non-Latin scripts, so they can stay as they are.

**My recommendation: stay on `claude-sonnet-4-6`.** The reason is the pack, not
the bill. Revisit it when a retry clears the card count, the first-card time and
the Max pack. Firmer count wording in the prompt might fix the undershoot, but
nobody has tested that. Sonnet 4.6 retires no earlier than 2027-02-17, so a move
is forced by early 2027 either way.

If you'd rather switch, it's about twenty minutes:
- the model ID
- the `thinking: {type: "disabled"}` line
- about 1.5× the `max_tokens`
- the same changes on `/api/try`, which uses this model too
- the four gates
- an update to `tests/ai-model.test.ts`

Generate is also the one route with a 120-second deadline, so afterwards build
one pack from a long PDF and watch it finish.

`tests/ai-model.test.ts` names `/api/generate` as the only route allowed on the
strong model, so a future feature can't reach for it by being copied from the pack
generator — the second one has to be declared on purpose.

---

## Not in this checklist, on purpose

These are the growth moves that need *you*, not code — I left them alone as you
asked:

- Posting in student subreddits / Discords where TurboLearn users complain
- Getting the first handful of real users so the honest-proof section on the
  landing page can eventually become real quotes (right now it argues the method,
  because invented testimonials are both a legal risk and the first thing a
  sceptical student spots)
- Recording a 30-second screen capture of a pack being built, for the landing page

---

## Translations — all 10 locales complete

Every string in the app is translated in every locale (si, es, fr, pt, de, hi, zh,
ja, ko), not just falling back to English. Korean was added last and is the tenth.
A parity check confirms 1,650/1,648 keys present in each, with `{n}`/`{count}`
placeholders intact — and it runs in `npm test`, so a key added to English in one
locale and forgotten in the other nine fails the build rather than shipping.

`/vs/turbolearn` is deliberately still English-only — it targets English search
intent, so translating it would work against the page's one job.
