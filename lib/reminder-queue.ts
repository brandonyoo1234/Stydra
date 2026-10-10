// Two of the day walks from lib/dates, for the two dates this module has an
// opinion about: when a pack was made, and when a student last studied.
// `studiedWithin` is named for its first caller and is really "is any of these
// day keys inside the last N days", which is exactly the question a pack's age
// is. Reading either date any other way is what tests/day-key.test.ts is for.
import { dayAfterKey, dayKey, localDateKey, studiedWithin } from "./dates";
import { isSamplePackTitle } from "./demo-packs/titles";

/**
 * Who the daily reminder reaches, and when the run has to stop.
 *
 * The cron sends one email per student with cards due, and each one costs three
 * sequential round trips: a Haiku call for the subject, a Resend send, and a
 * write marking them as done for the day. A second or two each, and they add up
 * in a single function invocation.
 *
 * `app/api/cron/reminders` declared `export const maxDuration = 60`. That line
 * was written to raise the ceiling — but this project runs on Fluid compute,
 * where the platform's own default is 300 seconds, so the line was lowering the
 * budget to a fifth of what the run already had. Whatever the number, the loop
 * had no idea it existed: it kept starting sends until the platform killed the
 * function mid-request, which is the expensive way to stop. The kill is abrupt,
 * so `Response.json(stats)` never runs and the log shows a timeout and nothing
 * else. Nobody finds out how many students were left.
 *
 * The part that actually costs subscriptions is quieter. `listUsers` returns a
 * stable order and the once-a-day guard only knows about today, so tomorrow's
 * run walks the same list from the same end and stops in about the same place.
 * The same prefix of students gets a reminder every single day; everyone past
 * the cutoff gets one never — and "never" is not a delay, it's the retention
 * feature not existing for them. On a growing list the people it misses are
 * whichever end the ordering puts last, and that is exactly as likely to be
 * every student who signed up this month.
 *
 * So: order by who has waited longest, using the mark the cron already writes,
 * and stop starting work before the platform stops it for us. A run that can't
 * reach everyone now reaches a *different* set tomorrow, which turns a hard
 * cutoff into a rotation — everyone hears from us, some a few days apart — and
 * it says in its own response how many it had to leave.
 */

/**
 * The route's `maxDuration`, mirrored here so the budget can be derived from it.
 *
 * Route segment config has to be a literal the bundler can read without running
 * anything, so the route can't import this — `tests/reminder-queue.test.ts`
 * checks that the two agree instead.
 */
export const REMINDER_MAX_DURATION_S = 300;

/**
 * Left unspent, for the send already in flight when the budget runs out.
 *
 * One recipient costs a model call plus an email plus a write; this is roughly
 * ten times that, because overshooting means the platform kill we're avoiding.
 */
export const REMINDER_HEADROOM_MS = 25_000;

/** How long the loop may go on starting new sends. */
export const REMINDER_BUDGET_MS = REMINDER_MAX_DURATION_S * 1000 - REMINDER_HEADROOM_MS;

/** A student to email, and when we last did. */
export type Recipient = {
  id: string;
  /** `profiles.last_reminder_sent`, or null for someone we've never emailed. */
  lastSent?: string | null;
};

/**
 * Longest wait first.
 *
 * Never-emailed sorts before every date because `""` is less than any ISO
 * string — a sentinel date would have to be older than the oldest real one, and
 * this is the same rule with nothing to keep in sync. Ties break on id so two
 * runs over the same data agree; without it a truncated run could cut the list
 * at a different place each time and skip someone twice in a row.
 */
export function sendOrder<T extends Recipient>(users: readonly T[]): T[] {
  return [...users].sort((a, b) => {
    const aSent = a.lastSent ?? "";
    const bSent = b.lastSent ?? "";
    if (aSent !== bSent) return aSent < bSent ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** What the cron reads off a profile row before it decides to email. */
export type ReminderProfile = {
  user_id: string;
  username?: string;
  reminders_enabled?: boolean;
  last_reminder_sent?: string;
  /**
   * Null is a value this column really holds, not a stand-in for absent.
   * db/language-unset.sql took the `not null default 'en'` off it precisely so
   * that "nobody has told us" could stop reading as "they chose English", and
   * a type that says `string | undefined` describes the shape this was wrong
   * about.
   */
  language?: string | null;
};

/**
 * One entry per student, out of a read that can return more than one row each.
 *
 * `new Map(rows.map((p) => [p.user_id, p]))` is one row per user only if the
 * table has one row per user. `profiles` has its unique index now —
 * db/profiles-unique.sql has been run, and what that stops is a *new*
 * duplicate, on the database it was run against; the write that races the Lemon
 * Squeezy webhook is what makes them — so what that Map really kept
 * was whichever row PostgREST happened to return last, across pages this code
 * doesn't control the order of.
 *
 * Two of these fields decide whether an email goes out, and on both the safe
 * answer is the strict one rather than the last one:
 *
 *   - `reminders_enabled: false` on any row is an opt-out. Someone who turned
 *     reminders off and kept receiving them has no reason left to believe the
 *     switch does anything, and it is the one setting here whose failure lands
 *     in their inbox rather than on a screen they can reload.
 *   - `last_reminder_sent` is the latest of them, so the once-a-day guard
 *     can't be talked out of it by an older row. ISO-8601 sorts as text.
 *
 * The other two are only ever rendered, so the first row carrying anything
 * wins: a blank name on one row shouldn't cost the greeting on another.
 */
export function profilesByUser(rows: readonly ReminderProfile[]): Map<string, ReminderProfile> {
  const merged = new Map<string, ReminderProfile>();
  for (const row of rows) {
    const id = row.user_id;
    if (typeof id !== "string" || !id) continue;
    const seen = merged.get(id);
    if (!seen) {
      merged.set(id, { ...row });
      continue;
    }
    if (row.reminders_enabled === false) seen.reminders_enabled = false;
    const sent = row.last_reminder_sent;
    if (sent && (!seen.last_reminder_sent || sent > seen.last_reminder_sent)) {
      seen.last_reminder_sent = sent;
    }
    if (!seen.username && row.username) seen.username = row.username;
    if (!seen.language && row.language) seen.language = row.language;
  }
  return merged;
}

/** Why a student is not being emailed, before anything about their cards. */
export type PrefsSkip = "opted-out" | "prefs-unknown";

/**
 * What a missing profile row means, which depends on whether the read finished.
 *
 * Every reason not to email somebody lives in `profiles`: the opt-out the
 * unsubscribe link writes, and the mark that says we already wrote today. The
 * cron reads that table in pages, and a page that fails takes rows with it
 * without saying which — so "no row for this student" arrives in two shapes
 * that look identical from here.
 *
 * On a whole read it means what it has always meant: they never opened
 * settings, and reminders are on by default. On a short one it means that *or*
 * their row is in the part that didn't arrive, and there is nothing left to
 * tell the two apart. The costs are not symmetric. Holding somebody back for a
 * day costs one reminder, and tomorrow's run sends it. Emailing on the guess
 * costs the unsubscribe: a student who turned reminders off and got one anyway
 * has been shown that the switch does nothing, and that is the setting whose
 * failure lands in an inbox rather than on a screen they can reload.
 *
 * So the absence is only read as consent when the read was complete.
 */
export function prefsVerdict(
  prof: ReminderProfile | undefined,
  prefsComplete: boolean,
): PrefsSkip | null {
  if (!prof) return prefsComplete ? null : "prefs-unknown";
  return prof.reminders_enabled === false ? "opted-out" : null;
}

/** A `card_progress` row, at the three columns "how many cards" is a question about. */
export type DueRow = { user_id: string; pack_id: number; card_index: number };

/**
 * Which packs each student can still study — the ones they made and the ones
 * they joined, for everybody at once.
 *
 * The per-student version of this is `readOwnedAndShared` in lib/study-packs.ts,
 * and it is the same union for the same reason: a progress row in a shared pack
 * is the member's own, and a screen that joins progress to owned packs only
 * drops it.
 */
export type PackAccess = {
  /** `packs`, at id and owner. */
  owned: readonly { id: number; user_id: string }[];
  /** `pack_members`, at pack and member. */
  joined: readonly { pack_id: number; user_id: string }[];
};

/**
 * Cards due per student, counted the way the app counts them.
 *
 * The cron used to count `card_progress` rows — `select("user_id")`, one bump
 * per row — and a progress row is not a card. lib/review-queue.ts has said so
 * at length since `oneRowPerCard` was written: the table's unique index is a
 * migration (db/one-row-per-key.sql covers it, and it has been run), so
 * wherever that file has not been pasted in, two tabs racing on one card leave
 * two rows and the same card counts twice. Every screen de-duplicates. The
 * email didn't, so it advertised a number the queue behind it disagreed with —
 * and the student who clicked through found the shortfall themselves.
 *
 * The row that outlives its pack is the worse half. Nothing deletes a
 * `card_progress` row when a student is removed from a shared pack, and
 * lib/pack-delete.ts cleans the child tables best-effort "on the understanding
 * that what is left is rows nothing reads". This read them. A student dropped
 * from a study group kept every row they had rated in its pack, each with a
 * `next_review` receding further into the past, and so was told "you have 30
 * cards due" every morning for a queue that opens empty — with no way to clear
 * it, because the cards are not theirs to clear. An unsubscribe link is the
 * only thing in that email that works, which makes this a defect that spends
 * the list.
 *
 * So: one entry per (student, pack, card), and only in packs that student can
 * still open. Both rules are the ones the screens already apply.
 *
 * What is deliberately left out is the third rule `cardsForRows` applies — that
 * the index still points at a card with both sides. Answering that means
 * reading the `flashcards` jsonb of every pack in the system inside one cron
 * invocation, which is the read this job has always refused. So the count can
 * still run ahead of the queue by cards a student trimmed out of their own
 * deck: a bounded overcount, in their own pack, from an edit they made.
 */
export function dueByUser(rows: readonly DueRow[], access: PackAccess): Map<string, number> {
  // A pack with nobody on it opens for nobody. Checked here rather than on the
  // rows, which is where it looks like it belongs: a progress row missing its
  // user is already dropped by the lookup below, because no key it can build
  // matches a pack. What isn't safe is writing a keyless pack into this set —
  // then the blank row and the blank owner agree, and the two of them count
  // each other.
  const reachable = new Set<string>();
  for (const p of access.owned) if (p.user_id) reachable.add(`${p.user_id}:${p.id}`);
  for (const m of access.joined) if (m.user_id) reachable.add(`${m.user_id}:${m.pack_id}`);

  const seen = new Set<string>();
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!reachable.has(`${row.user_id}:${row.pack_id}`)) continue;
    const card = `${row.user_id}:${row.pack_id}:${row.card_index}`;
    if (seen.has(card)) continue;
    seen.add(card);
    counts.set(row.user_id, (counts.get(row.user_id) ?? 0) + 1);
  }
  return counts;
}

/**
 * How recently a student must have studied to be worth emailing, or null for
 * everyone with cards due.
 *
 * Reads `REMINDER_ACTIVE_WITHIN_DAYS`. Unset is the behaviour this job has
 * always had, so the gate is something a deployment turns on rather than
 * something a deploy imposes.
 *
 * It exists because of what the mail log says. Gmail refused 65 of the 66
 * reminders this domain has sent — `550-5.7.1`, every one of them transient,
 * not a single spam complaint among them. That is not content scoring, it is a
 * new sending domain with no reputation, and the only thing that builds one is
 * mail that people open. Every send to somebody who last studied in June is a
 * send that will not be opened, and during a warm-up those are the expensive
 * ones: they are most of the volume and none of the signal.
 *
 * A daily cap would be the other lever and it would be theatre here — the list
 * is about seven students a day, already under any cap worth writing. Who is
 * mailed is the only dial with anything on it.
 *
 * Deliberately unbounded above: 3650 is a fine way to say "everyone", and a
 * number that large is indistinguishable from unset, which is the default. What
 * is rejected is a value that isn't a positive whole number — a blank, a typo,
 * a `14d` — and rejection means the gate is off. A parse that fell back to some
 * small default instead would read an environment mistake as an instruction to
 * stop emailing most of the list, and nobody would find out from a 200.
 */
export function activeWindowDays(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Whether the engagement gate holds this student back tonight.
 *
 * `null` is "send". "held" is the gate doing its job. "first-contact" is the
 * one exemption, and it is the whole reason this is a verdict rather than a
 * boolean: the run counts it, so a night where the exemption did the work says
 * so in its own response.
 *
 * The gate had no floor. `REMINDER_ACTIVE_WITHIN_DAYS=14` is live in production
 * (RESUME.md), and re-entry needs a `study_sessions` row, which only the app
 * writes — so a student who studied once and went quiet for fifteen days scored
 * false here on that run and on every later one, because the row never gets
 * newer while they are away. The thing that could bring them back is the mail
 * the gate stopped.
 *
 * That used to be the end of the sentence — "there is no second channel: no
 * push anywhere in the tree, and lib/reminders.ts is the only sender". It is
 * not true any more and the difference matters, because the rest of this
 * comment leans on it. `runPushSends` (lib/push-send.ts) is called from the
 * cron *after* the email loop and is handed the whole user list, so none of
 * the `continue`s in that loop reach it: a student this gate holds still gets
 * a push if they have cards due. Push has its own key pair and its own
 * delivery and spends none of the sending reputation this gate is protecting,
 * which is what makes holding the mail back affordable rather than merely
 * cautious.
 *
 * The catch is who can be pushed to. A subscription is only ever created on a
 * finished session summary (components/PushAsk.tsx), so the second channel is
 * open to exactly the students who have rated a card — which is the same door
 * the due count is behind. That is why the screens that end a piece of work
 * lead into the cards rather than onto a page about them (see
 * tests/first-card.test.ts): it is not a funnel nicety, it is what decides
 * whether this gate is a reputation guard or a wall.
 *
 * The exemption is for someone we have never written to. Holding back mail
 * protects a sending reputation from people who have shown they don't want it,
 * and a student with no `last_reminder_sent` has shown nothing — there is no
 * unopened mail of ours in their inbox to have soured. What stops it becoming a
 * drip is the field itself: the cron writes `last_reminder_sent` on a
 * successful send and nothing ever writes it back to null, so this exemption
 * fires at most once in the life of an account. No counter, no second column,
 * nothing that can drift out of step with the sends.
 *
 * What is deliberately *not* here is a periodic win-back — "one send a month to
 * a lapsed student" — which is the other half of the fix this was filed with. A
 * monthly send with no terminal condition is twelve a year, for ever, to
 * somebody who has opened none of them: a slow drip is still a drip, and it is
 * the exact mail Gmail refused 65 of 66 times. The accounts an advert buys are
 * all never-emailed ones, so the exemption above reaches every one of them; a
 * monthly win-back would reach only the backlog, and would spend the
 * deliverability the new accounts' mail depends on to do it.
 */
export type DormantVerdict = "held" | "first-contact";

export function dormantVerdict(input: {
  /** `activeWindowDays(...)`: null when the gate is off. */
  windowDays: number | null;
  /** The day keys this student has studied on. */
  studyDays: readonly string[];
  /** `profiles.last_reminder_sent`, or null for someone we've never emailed. */
  lastSent?: string | null;
  today?: Date;
}): DormantVerdict | null {
  if (input.windowDays === null) return null;
  if (studiedWithin(input.studyDays, input.windowDays, input.today)) return null;
  return input.lastSent ? "held" : "first-contact";
}

// ── The one-time activation nudge ──────────────────────────────────────────

/**
 * Whether a student has already studied on the day the cron is running.
 *
 * `today` is the server's key and every key in `days` was written by a
 * student's browser. The job runs at 14:00 UTC, by which hour everything from
 * UTC+10 east has turned the page: a student in Auckland who cleared their
 * queue at half past midnight wrote tomorrow's key. So the day after counts
 * too, the same one-day allowance `streakFromDays` and `studiedWithin` make on
 * the same rows, and no further: no timezone is more than a day from another.
 *
 * One definition because two messages lean on it. The streak-at-risk push is
 * not sent to a streak that is already safe, and the due reminder, on mail and
 * on push, does not open with "don't break your streak" to a student who kept
 * it this morning. When each had its own copy only the first one asked.
 */
export function studiedTodayOn(days: readonly string[], today: string): boolean {
  return days.includes(today) || days.includes(dayAfterKey(today));
}

/**
 * How new a student's pack has to be for the nudge that says it is waiting.
 *
 * The mail is about a pack somebody made and never opened again, and that
 * sentence stops being true of the moment somewhere around a fortnight: past
 * it, "your flashcards are waiting" is not an activation nudge, it is a
 * resurrection mail to a cold address — the volume-without-signal this domain
 * cannot afford while it is still earning delivery. The bound also decides what
 * the first run after this ships does: with it, the backlog of old accounts
 * that never rated a card is out of scope, and only the accounts an advert is
 * currently buying are in it.
 */
export const ACTIVATION_WITHIN_DAYS = 14;

/**
 * The same bound, as a dial the owner can turn without a deploy.
 *
 * The fortnight above is the right default and the wrong permanent rule. It
 * was chosen to keep this mail pointed at accounts an advert is currently
 * buying, and it does — but it also silently puts every account older than it
 * out of reach for ever, and that set is not a rounding error. Most of the
 * people who have ever made a pack here made exactly one and never came back;
 * all of them are months past day fourteen, none of them has ever been sent
 * this message, and the only way to reach them was to edit this constant and
 * ship. That is a deploy to send an email, which means it does not happen.
 *
 * So: `REMINDER_ACTIVATION_WITHIN_DAYS=400` for one night reaches the backlog,
 * and unset goes on meaning fourteen.
 *
 * It fails the opposite way to `activeWindowDays`, deliberately. There, an
 * unparseable value turns a gate *off*, because that gate withholds mail and
 * reading a typo as "withhold from nearly everyone" would be the expensive
 * mistake. Here the gate withholds mail from strangers, so the same charity
 * would turn a typo into a blast to every dormant account this product has
 * ever had, off one bad character in a dashboard field. A value that is not a
 * positive whole number means the default, which is the answer that was true
 * before anyone touched it.
 */
export function activationWindowDays(raw: string | undefined): number {
  if (raw === undefined) return ACTIVATION_WITHIN_DAYS;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return ACTIVATION_WITHIN_DAYS;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n > 0 ? n : ACTIVATION_WITHIN_DAYS;
}

/**
 * How much of a student's own pack title an email body will carry.
 *
 * The title is theirs, and nothing in the app caps it at write time. It is
 * rendered, escaped, into one line of a message — so it is bounded here rather
 * than trusted to be short.
 */
export const ACTIVATION_TITLE_MAX = 80;

/**
 * The pack an activation mail names, the day it was made, and its id.
 *
 * The id is not for the message — the screen it links to deals whatever that
 * student has — it is for the link's `pack=`, so a return can be attributed to
 * the pack that earned it rather than to "a reminder, some night".
 */
export type StarterPack = { id: number; title: string; createdAt: string };

/** `packs`, at the columns the starter question is asked of. */
export type PackRow = {
  id: number;
  user_id: string;
  title?: string | null;
  created_at?: string | null;
};

/**
 * The newest pack of each student who has never rated a card.
 *
 * This is the hole the funnel falls into. `/claim` — the last write an advert's
 * visitor makes — inserts one `packs` row and nothing else: no `card_progress`,
 * no `study_sessions`. The daily reminder is built from `card_progress` alone,
 * so an account that has never rated a card has nothing due, on its first night
 * and on every night after, and is filed under `skippedNoDue` for ever. The app
 * disagrees with its own email about this: `buildReviewQueue` deals cards the
 * student has never seen, so the dashboard shows them a review button for a
 * queue the only outbound channel says is empty.
 *
 * Owned packs only. A pack somebody joined is someone else's work and its
 * `created_at` is the day the owner made it, not the day this student arrived —
 * neither the sentence nor the window would mean what it says.
 *
 * `rated` is every user id with a `card_progress` row, which is why the cron
 * pays for a second walk of that table: the read behind the due count is
 * filtered to rows due today, and a student who has rated everything into next
 * week is absent from it while being the last person who should hear that their
 * flashcards are waiting.
 *
 * Not the ready-made sample either. components/DemoPackOffer writes it as an
 * ordinary row under the student's own id, and since every signup can take it
 * free it is most of the new rows this reads: three of four in one fortnight.
 * The mail this feeds says "your flashcards are waiting" and names the pack as
 * theirs, which of our deck is false, and an account that got it was an account
 * the no-pack nudge could never ask for its own notes. Skipped rather than
 * ranked last, so a student with a pack of their own beside a newer sample is
 * told about the one they made. `isSamplePackTitle` says how a sample is known
 * and why a renamed one reads as theirs.
 */
export function startersByUser(
  packs: readonly PackRow[],
  rated: ReadonlySet<string>,
): Map<string, StarterPack> {
  const newest = new Map<string, StarterPack>();
  for (const p of packs) {
    if (!p.user_id || rated.has(p.user_id)) continue;
    if (isSamplePackTitle(p.title)) continue;
    const createdAt = typeof p.created_at === "string" ? p.created_at : "";
    // No date, no window, and the window is what keeps this a nudge rather than
    // a mailshot at the whole backlog.
    if (!createdAt) continue;
    // An untitled pack still qualifies its owner; the body just doesn't name
    // it. Dropping them would be the app refusing to help a student because of
    // a blank field they never filled in.
    const title = typeof p.title === "string" ? p.title.trim().slice(0, ACTIVATION_TITLE_MAX) : "";
    const seen = newest.get(p.user_id);
    if (seen && seen.createdAt >= createdAt) continue;
    newest.set(p.user_id, { id: p.id, title, createdAt });
  }
  return newest;
}

/**
 * The pack to name in tonight's activation mail, or null for no mail.
 *
 * Capped at one send per account, ever, by `last_reminder_sent`: null is the
 * only value that passes, the cron writes a timestamp there on a successful
 * send, and nothing writes it back. So this cannot become a drip even if the
 * student never returns — which is the point, since a student who never returns
 * is precisely who would otherwise receive it every night.
 *
 * It also means the nudge never competes with the daily reminder. An account
 * that starts rating cards has `card_progress` rows, is no longer a starter,
 * and gets the due mail instead.
 *
 * Never on the day the pack was made. The cron runs at 14:00 UTC, which is
 * 19:30 in Colombo and 23:00 in Seoul: the evening a student sits down in. A
 * pack made eight minutes before the run belongs to somebody who is about to
 * study it, "your flashcards are waiting" told them nothing, and the send
 * stamped `last_reminder_sent` — so the one mail the account will ever get was
 * spent on the one evening it was not needed. `noPackNudge` refuses the signup
 * day for the same reason. The pack waits for the next run, and a student who
 * rated a card in between has stopped being a starter by then.
 *
 * One clock for the whole function: the pack's day is `dayKey` of the stored
 * `packs.created_at`, a timestamp Postgres hands back in UTC, and today is
 * `localDateKey` of this process, which is UTC where the cron runs. They are
 * the two keys `studiedWithin` compares one line down, so the floor and the
 * window cannot disagree about which day it is. A pack dated after today waits
 * too; the window alone used to let tomorrow's key through.
 *
 * The floor costs the window its first night and nothing else: a pack is
 * eligible from the day after it was made to the last day of the window, which
 * is thirteen nights of the default fourteen. A window of 1 means today only
 * and so reaches nobody, here as in `noPackNudge`; 2 is the smallest value of
 * `REMINDER_ACTIVATION_WITHIN_DAYS` that sends anything.
 */
export function activationPack(input: {
  /** From `startersByUser`. */
  pack?: StarterPack;
  /** `profiles.last_reminder_sent`, or null for someone we've never emailed. */
  lastSent?: string | null;
  windowDays?: number;
  today?: Date;
}): StarterPack | null {
  const { pack, lastSent } = input;
  if (!pack || lastSent) return null;
  const days = input.windowDays ?? ACTIVATION_WITHIN_DAYS;
  const made = dayKey(pack.createdAt);
  if (made >= localDateKey(input.today)) return null;
  return studiedWithin([made], days, input.today) ? pack : null;
}

// ── The no-pack nudge ──────────────────────────────────────────────────────

/**
 * Everyone who holds a pack of their own: one they made, or one somebody
 * added them to.
 *
 * It was every owner of any row, and the sample is a row. So an account that
 * had pressed "try the sample" and built nothing counted as holding a pack, and
 * was out of reach of the one message written for it, on mail and on push. The
 * rule is the home screen's (`isOwnPack` in lib/own-pack-count.ts): the sample
 * is known by its exact title in any of the ten languages, and a sample the
 * student renamed is theirs.
 *
 * It widens nobody's allowance. The mail is still `noPackNudge`, one per
 * account for the life of the account and inside the fortnight; the push is
 * still the three day-1/3/7 steps. What changes is who those caps are spent on.
 *
 * A joined pack counts whatever it is called. It is somebody else's work the
 * student was invited to, and "your first pack takes 20 seconds" to a student
 * studying a friend's deck is the sentence `holders` was written to stop.
 */
export function ownPackHolders(
  owned: readonly PackRow[],
  joined: readonly { pack_id: number; user_id: string }[],
): Set<string> {
  const holders = new Set<string>();
  for (const p of owned) if (p.user_id && !isSamplePackTitle(p.title)) holders.add(p.user_id);
  for (const m of joined) if (m.user_id) holders.add(m.user_id);
  return holders;
}

/**
 * Whether tonight is the one night this account hears from us.
 *
 * The two messages above both need something the student made. The daily
 * reminder needs a `card_progress` row; the activation nudge needs a pack. An
 * account that signed up and built nothing has neither, so it was counted
 * under `skippedNoDue` on its first night and on every night after — for ever,
 * and with no other channel, since email is the only one this app has. That is
 * not an edge: 62 of 99 accounts were in it when this was written, which is
 * most of what the advertising bought.
 *
 * Four conditions, and each is a way this could have become a mailshot:
 *
 *   • No pack of their own and none they were added to. `holdsPack` is asked
 *     of both tables, because a student studying somebody else's pack is not
 *     an account that never started.
 *   • Never written to. `last_reminder_sent` is the cap and the same one the
 *     activation nudge uses: null is the only value that passes, the cron
 *     writes a timestamp on a successful send, and nothing writes it back. One
 *     per account for the life of the account, with no counter to drift.
 *   • Not on the day they signed up. Somebody who registered this afternoon
 *     and has not built a pack yet is in the middle of doing it, or asleep;
 *     mail tonight is the product interrupting its own onboarding.
 *   • Inside the fortnight. Past `ACTIVATION_WITHIN_DAYS`, "your first pack
 *     takes 20 seconds" is not a nudge to a new account, it is a cold mailshot
 *     to a stranger who signed up in March — the volume-without-signal a
 *     sending domain on "very low reputation" cannot afford, and the reason
 *     the backlog of old accounts is deliberately out of scope.
 *
 * Pure, and takes its clock, so all four can be tested without a cron.
 */
export function noPackNudge(input: {
  /** Owns or has been added to at least one pack. */
  holdsPack: boolean;
  /** `auth.users.created_at` — the signup, which is all these accounts have. */
  createdAt?: string | null;
  /** `profiles.last_reminder_sent`, or null for someone we've never emailed. */
  lastSent?: string | null;
  windowDays?: number;
  today?: Date;
}): boolean {
  if (input.holdsPack || input.lastSent) return false;
  const signedUp = dayKey(input.createdAt);
  // No parseable signup day, no window — and the window is the whole of what
  // keeps this one nudge from being a mailshot at every account ever made.
  if (!signedUp) return false;
  if (signedUp >= localDateKey(input.today)) return false;
  return studiedWithin([signedUp], input.windowDays ?? ACTIVATION_WITHIN_DAYS, input.today);
}

/**
 * The kill switch, read the way `REMINDER_ACTIVE_WITHIN_DAYS` is read.
 *
 * Default on, because a feature that ships off ships untested. It is here at
 * all because this is the only mail in the app that goes to somebody who has
 * never used the product, and stydra.xyz is still earning its delivery back —
 * so the owner needs one line of environment between them and a bad week,
 * rather than a deploy.
 */
export function noPackEnabled(raw: string | undefined): boolean {
  return raw !== "0";
}

/**
 * Whether there is still time to start another send.
 *
 * Asked before the paid work, never during it: the point is to stop cleanly
 * with the response intact, not to abandon an email halfway out the door.
 */
export function outOfTime(
  startedAt: number,
  now: number,
  budgetMs: number = REMINDER_BUDGET_MS,
): boolean {
  return now - startedAt >= budgetMs;
}
