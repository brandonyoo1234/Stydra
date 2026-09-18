# R: Reminder cron (static subjects, tagged links, no-pack nudge, exam subject)

Goal: stop paying Haiku per subject line, tag every reminder link so returns can be counted, and give the 62 never-built-a-pack accounts one nudge, with an exam-aware subject when an exam is close.

Findings: retention#7 (MILLION-PLAN.md:471), retention#11 (:485), product#14 (:483), retention#2 part (3) (exam subject, :461).

## Schema verdict
Code-only. It reads existing `auth.users.created_at` (already in the `listUsers` response), `packs`, `pack_members`, `card_progress`, `profiles.last_reminder_sent` and `exam_dates`. No new table, column, policy or env var. `REMINDERS_AI=1` becomes an optional opt-in; nobody needs to set it.

product#14's "pause the cron" is an owner decision (vercel.json) and is not part of this brief. See the email-reputation note below.

## Files and design

1. Static subjects by default. lib/reminders.ts:192.
   - `if (!key || process.env.REMINDERS_AI === "0")` becomes `if (!key || process.env.REMINDERS_AI !== "1")`.
   - The template pool already exists: `SUBJECT_KEYS` :133 and `fallbackSubject` :138, with 6 localised subjects in en.ts:1810-1815.
   - tests/reminder-email.test.ts:136 and :264: `delete process.env.REMINDERS_AI` becomes `process.env.REMINDERS_AI = "1"` (the AI-path tests must opt in). :36 (`= "0"`) can stay.
   - REMINDERS-SETUP.md:46: reword to "`REMINDERS_AI=1`: opt in to a Claude-written subject line (default: templates)". tests/docs.test.ts may grep this file; run it.

2. Tagged links. lib/reminders.ts.
   - Add `export function reminderUrl(path: "/review" | "/upload", campaign: "due" | "activation" | "nopack" | "exam", medium: "email" | "push" = "email")`, which returns `${APP_URL}${path}?utm_source=reminder&utm_medium=${medium}&utm_campaign=${campaign}`. P reuses it with `medium: "push"`.
   - :242 `emailHtml` `studyUrl = reminderUrl("/review", ctx.examDays ? "exam" : "due")`. This moves /dashboard to /review per retention#11: `buildReviewQueue` deals exactly the due cards the email counts.
   - :293 `emailText`: the same URL.
   - :338 `activationHtml` and :382 `activationText`: `reminderUrl("/review", "activation")`.
   - In HTML, write the href as `escapeHtml(studyUrl)` (:266, :362) so `&` becomes `&amp;`; the text parts stay raw.
   - Tests to update:
     - tests/reminder-activation.test.ts:377 regex becomes `/href="[^"]*\/review\?utm_source=reminder&amp;utm_medium=email&amp;utm_campaign=activation"/`. The current `\/review"` no longer matches once a query follows.
     - tests/reminder-email.test.ts:406 `includes("/dashboard")` becomes `includes("/review?utm_source=reminder")`.

3. No-pack nudge (retention#7).
   - lib/reminder-queue.ts, next to `activationPack` :431: add pure `noPackNudge({ holdsPack, createdAt, lastSent, today?, windowDays? }): boolean`. It returns true only if:
     - `!holdsPack`
     - `!lastSent`
     - `createdAt` parses
     - `dayKey(createdAt) < localDateKey(today)` (never on the signup day)
     - `studiedWithin([dayKey(createdAt)], windowDays ?? ACTIVATION_WITHIN_DAYS /* 14, :352 */, today)`
   - app/api/cron/reminders/route.ts:
     - :228-229 users map adds `created_at: u.created_at`. P adds `app_metadata` on the same line, so the same fixer does both.
     - `dueCounts` :92-142 also returns `holders: new Set([...owned.rows.map(r => r.user_id), ...joined.rows.map(r => r.user_id)])` and `holdersKnown: owned.complete && joined.complete`. A truncated read turns the branch off for the run, the same rule as `startersKnown` :139.
     - Loop at ~:428: after `starter`, compute `const nopack = dueToday > 0 || starter || !dueRead.holdersKnown ? false : noPackNudge({ holdsPack: dueRead.holders.has(u.id), createdAt: u.created_at, lastSent: u.lastSent })`.
     - The skip at :429 becomes `if (dueToday <= 0 && !starter && !nopack)`.
     - `dormantVerdict` is skipped for nopack, as it is for starter.
     - Add `stats.withNoPack`, and extend the `wouldEmail` kind union at :383 with `"nopack"`.
     - Subject `nopackSubject(locale)`; send `sendNoPackEmail({...})`, which mirrors `sendActivationEmail` :417 through the shared `postEmail`.
     - On "sent", the existing `saveProfile(last_reminder_sent)` makes it once ever.
   - lib/reminders.ts: `noPackHtml` / `noPackText` mirror `activationHtml` :333 and `activationText` :375 (no pack title), linking `reminderUrl("/upload", "nopack")`.
   - New keys in `email` (en.ts:1809) and all 10 locales:
     - `subjectNoPack` "Turn one page of notes into flashcards in 20 seconds"
     - `noPackHeadline` "Your first pack takes 20 seconds"
     - `noPackLine` "Paste a page of notes or snap a photo, and Stydra makes the flashcards and schedules the reviews."
     - `noPackCta` "Make my first pack →"
     - `noPackWhy` "You get this once, because you signed up for Stydra and haven't made a pack yet."
   - When P lands, push goes first for subscribed users. No-pack users rarely have a subscription (the ask is at session end), so email is the realistic channel.

4. Exam-aware subject.
   - Cron: one extra read after :314: `fetchAllRows<{user_id:string; exam_date:string}>(() => admin.from("exam_dates").select("user_id, exam_date"), "id")`.
   - Build `examDays: Map<userId, number>` as the smallest `getDaysUntilExam(dayKey(exam_date))` (lib/spaced-repetition.ts:145) in 2..14.
   - A failed or truncated read gives an empty map plus `console.error`, never a 500.
   - For due mails only (not starter or nopack): when `examDays.get(u.id)` exists and `dueToday >= 2`, subject `t("subjectExam", { days, due })` = "Exam in {days} days: {due} cards to review". This replaces `buildSubject`, and `ReminderCtx` gains an optional `examDays` used for the utm campaign.
   - No pack title in the subject, so there is no untrusted text there and no extra title read.
   - 1 key x 10 locales.

## Owner paste / env
None required.
- Optional: `REMINDERS_AI=1` to get the Haiku subjects back.
- Owner decision, not code: product#14 and retention#4 advise sending only wanted mail while stydra.xyz reputation is "very low". The no-pack nudge is a once-ever mail to accounts under 14 days old; if the owner wants zero cold mail, add `REMINDER_NOPACK=0` as a kill switch (read as `!== "0"`, default on).

## Tests to add
- tests/reminder-queue.test.ts, `noPackNudge`:
  - holder false/true
  - lastSent set gives false
  - signup today gives false; 1 day old gives true; 15 days old gives false
  - bad createdAt gives false
- tests/reminder-nopack.test.ts (new, next to reminder-activation.test.ts):
  - HTML and text both link `/upload?utm_source=reminder...campaign=nopack` and carry the unsubscribe and `lang` link, like activation :360-370
  - escaped username
  - no markup in text
  - every locale resolves the 5 keys
- tests/reminder-email.test.ts: with `REMINDERS_AI` unset and `ANTHROPIC_API_KEY` set, `buildSubject` makes no fetch (the stub asserts it was not called); due links carry `campaign=due`; `examDays` gives `campaign=exam` and the exam subject.
- Cron wiring: there is no route-level harness. tests/reminder-activation.test.ts:52 and tests/reminder-due.test.ts:41 source-scan the route (`withoutComments(readFileSync(...))`), so follow that: assert `holdersKnown` gates the nopack branch, the exam_dates read goes through `fetchAllRows` (tests/unbounded-reads.test.ts enforces paging), and its failure is not a `Response.json(..., 500)`. Keep the decisions in pure helpers so they are unit-tested.

## Wave 1 conflict risk
- app/api/cron/reminders/route.ts: W1-E risk#17 changes :195 (constant-time compare). R edits :92-142, :228, :314 and :383-510. Separate hunks, but P and H (:466 grace) touch the same loop, so one fixer does R then P, and H's one-token edit is rebased in.
- lib/reminders.ts: W1-E risk#16 changes `signingKey` :63-66 (drop the service-role fallback, maybe refuse without `UNSUB_SECRET`). If E makes the key required and the owner has not set it, every email send (including nopack) is refused. Check E's merged behaviour and keep `CRON_SECRET` as an accepted key.
- lib/i18n/dictionaries/*.ts: every fixer adds keys; rebase.
- REMINDERS-SETUP.md, lib/reminder-queue.ts: no W1 owner.

## Effort
S.

## Revenue impact
3. 62 of 99 accounts never built a pack and the only contact they get is this nudge, and tagged links are what prove any return channel works, but email delivery is currently poor, so the upside is capped until reputation or push (P) recovers.
