/**
 * Two sentences the reminders said that the student could check and find false.
 *
 * "Your flashcards are waiting. They're in your pack: Photosynthesis (sample
 * pack)" went to an account that had made nothing. components/DemoPackOffer
 * writes the ready-made sample as an ordinary `packs` row under the student's
 * own id, and the cron read any owned row as a pack the student holds: the
 * activation nudge named our deck as theirs, and the one message that asks for
 * their own notes, the no-pack nudge, could never reach them. Three of four new
 * packs in a fortnight were samples.
 *
 * "Don't break your 5-day streak" went to a student who had studied that
 * morning. The push half already knew better (`studiedToday` in
 * lib/push-send.ts keeps the streak-at-risk notification from a streak that is
 * safe); the mail and the due push did not ask.
 *
 * The first half of this file is the cron itself, run as a `?preview=1`
 * rehearsal against a stub of Supabase on a loopback port: five students in
 * English and five in Korean, each holding what the sentence above describes.
 * A rehearsal sends nothing and writes nothing, and the stub answers anything
 * that is not a read with a 500 and remembers it, so a run that tried is a red
 * test rather than a quiet one. The second half is the pure rules.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as queue from "../lib/reminder-queue";
import { SAMPLE_PACK_TITLES } from "../lib/demo-packs/titles";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { daysBefore, localDateKey } from "../lib/dates";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const NOW = new Date();
const TODAY = localDateKey(NOW);
const ago = (n: number) => daysBefore(NOW, n);
const stamp = (n: number) => `${ago(n)}T08:00:00.000Z`;

// ── the fixture: five students, twice ─────────────────────────────────────

type Row = Record<string, unknown>;
const users: Row[] = [];
const packs: Row[] = [];
const progress: Row[] = [];
const sessions: Row[] = [];
const profiles: Row[] = [];
const OWN_PACK: Record<string, number> = {};
const SAMPLE_PACK: Record<string, number> = {};

const sub = (id: string) => ({
  push: [{ endpoint: `https://push.invalid/${id}`, p256dh: "pub", auth: "sec", tz: "Asia/Seoul", at: stamp(2) }],
});

let nextId = 1;
function student(locale: Locale, n: number, opts: {
  sample?: number;
  own?: number;
  due?: "sample" | "own";
  studied?: number[];
  subscribed?: boolean;
}) {
  // The cron prints the first eight characters of an id, so the part that
  // tells these ten apart is at the front.
  const id = `${locale}${n}-0000-4000-8000-00000000000${n}`;
  users.push({
    id,
    email: `${locale}${n}@students.invalid`,
    created_at: stamp(5),
    app_metadata: opts.subscribed ? sub(id) : {},
  });
  profiles.push({ id: nextId++, user_id: id, username: null, reminders_enabled: true, last_reminder_sent: null, language: locale });
  if (opts.own !== undefined) {
    OWN_PACK[id] = nextId;
    packs.push({ id: nextId++, user_id: id, title: "Cell biology, week 3", created_at: stamp(opts.own) });
  }
  if (opts.sample !== undefined) {
    SAMPLE_PACK[id] = nextId;
    packs.push({ id: nextId++, user_id: id, title: SAMPLE_PACK_TITLES[locale], created_at: stamp(opts.sample) });
  }
  if (opts.due) {
    const pack = opts.due === "sample" ? SAMPLE_PACK[id] : OWN_PACK[id];
    for (let i = 0; i < 3; i++) {
      progress.push({ id: nextId++, user_id: id, pack_id: pack, card_index: i, next_review: TODAY });
    }
  }
  for (const d of opts.studied ?? []) sessions.push({ id: nextId++, user_id: id, studied_at: ago(d) });
  return id;
}

const ID: Record<string, string[]> = {};
for (const locale of ["en", "ko"] as const) {
  ID[locale] = [
    // 1. Took the sample, never rated a card.
    student(locale, 1, { sample: 2, subscribed: true }),
    // 2. Took the sample and rated three of its cards, which are due tonight.
    student(locale, 2, { sample: 4, due: "sample", studied: [3] }),
    // 3. Made a pack, then took the sample, and has rated neither. The sample
    //    is the newer row, which is the one a newest-pack rule picks.
    student(locale, 3, { own: 3, sample: 1 }),
    // 4. Five days running, today among them, with three cards due.
    student(locale, 4, { own: 9, due: "own", studied: [0, 1, 2, 3, 4], subscribed: true }),
    // 5. Five days running up to yesterday, and three cards due.
    student(locale, 5, { own: 9, due: "own", studied: [1, 2, 3, 4, 5], subscribed: true }),
  ];
}

// ── the stub ──────────────────────────────────────────────────────────────

const writes: string[] = [];
const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://stub");
  const send = (body: unknown, status = 200) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.method !== "GET") {
    writes.push(`${req.method} ${url.pathname}`);
    return send({ message: "this stub is read-only" }, 500);
  }
  if (url.pathname === "/auth/v1/admin/users") {
    return send({ users: url.searchParams.get("page") === "1" ? users : [], aud: "authenticated" });
  }
  // Every table here fits in one page, so a second page is an empty one.
  if (Number(url.searchParams.get("offset") ?? 0) > 0) return send([]);
  switch (url.pathname) {
    case "/rest/v1/packs": return send(packs);
    case "/rest/v1/pack_members": return send([]);
    case "/rest/v1/profiles": return send(profiles);
    case "/rest/v1/study_sessions": return send(sessions);
    case "/rest/v1/exam_dates": return send([]);
    case "/rest/v1/card_progress":
      // Both walks of this table are answered with the same rows: every card
      // in the fixture that has been rated is also due tonight.
      return send(progress);
    default: return send({ message: `no such table in the stub: ${url.pathname}` }, 404);
  }
});

type Planned = { user: string; kind: string; due: number; streak: number; locale: string; subject: string; pack?: number; studiedToday?: boolean };
type Report = Record<string, unknown> & { wouldEmail: Planned[] };

let reminders: typeof import("../lib/reminders");
let pushSend: typeof import("../lib/push-send");
let report: Report;
const realFetch = globalThis.fetch;
const realRandom = Math.random;
const leaked: string[] = [];

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  // The kill switch, before anything that could make a request is imported.
  globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (new URL(href).hostname !== "127.0.0.1") {
      leaked.push(new URL(href).hostname);
      return Promise.reject(new Error("blocked: this test only speaks to its own stub"));
    }
    return realFetch(input, init);
  }) as typeof fetch;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
  process.env.CRON_SECRET = "a-stub-secret-for-the-rehearsal";
  delete process.env.RESEND_API_KEY;
  delete process.env.NEXT_PUBLIC_APP_URL;
  delete process.env.REMINDER_ACTIVE_WITHIN_DAYS;
  delete process.env.REMINDER_ACTIVATION_WITHIN_DAYS;
  delete process.env.REMINDER_NOPACK;
  reminders = await import("../lib/reminders");
  pushSend = await import("../lib/push-send");
  const { GET } = await import("../app/api/cron/reminders/route");
  // The first of each pool of three, every time, so a subject can be compared
  // to the sentence it should be and not to a set it should be in.
  Math.random = () => 0;
  const res = await GET(new Request("http://localhost/api/cron/reminders?preview=1", {
    headers: { authorization: "Bearer a-stub-secret-for-the-rehearsal" },
  }));
  assert.equal(res.status, 200);
  report = await res.json() as Report;
  for (const l of LOCALES) await loadDictionary(l);
});

after(() => {
  Math.random = realRandom;
  globalThis.fetch = realFetch;
  server.close();
});

const planned = (id: string) => report.wouldEmail.filter((w) => w.user === id.slice(0, 8));
const t = (locale: Locale, key: string, vars?: Record<string, string | number>) => translate(locale, `email.${key}`, vars);

// ── the cron, rehearsed ───────────────────────────────────────────────────

test("the rehearsal read the stub, wrote nothing, and reached nowhere else", () => {
  // REMINDER_TRUTH_PRINT=1 prints the plan, for reading a before and an after.
  if (process.env.REMINDER_TRUTH_PRINT) {
    for (const w of report.wouldEmail) console.log(`plan ${w.user} ${w.kind} due=${w.due} streak=${w.streak} pack=${w.pack ?? "-"} | ${w.subject}`);
    console.log(`plan push due=${report.pushDue} streak=${report.pushStreak} nopack=${report.pushNoPack} wouldSend=${report.pushWouldSend}`);
  }
  assert.equal(report.preview, true);
  assert.equal(report.users, 10);
  assert.equal(report.sent, 0);
  assert.equal(report.pushSent, 0);
  assert.deepEqual(writes, [], "the rehearsal tried to write");
  assert.deepEqual(leaked, [], "the rehearsal tried to leave the machine");
});

for (const locale of ["en", "ko"] as const) {
  test(`${locale}: a student holding only the sample is asked for their own notes, not told our deck is their pack`, () => {
    const [one] = planned(ID[locale][0]);
    assert.ok(one, "nothing was planned for them at all");
    assert.equal(one.kind, "nopack");
    assert.equal(one.subject, t(locale, "subjectNoPack"));
  });

  test(`${locale}: a sample-only student with due sample cards gets the count, and no sentence about a pack of theirs`, () => {
    const [two] = planned(ID[locale][1]);
    assert.ok(two, "nothing was planned for them at all");
    assert.equal(two.kind, "due");
    assert.equal(two.due, 3);
    assert.equal(two.subject, t(locale, "subjectDue", { count: 3 }));
    // The whole message, not only its subject: the body is where a pack would
    // be named, and the title is the one string that would give it away.
    const ctx = { due: 3, streak: 0, locale, studiedToday: false };
    const tr = (key: string, vars?: Record<string, string | number>) => t(locale, key, vars);
    for (const body of [reminders.emailHtml(ctx, "tok", tr), reminders.emailText(ctx, "tok", tr), two.subject]) {
      assert.ok(!body.includes(SAMPLE_PACK_TITLES[locale]), "the due reminder names the sample");
      assert.ok(!/your pack/i.test(body), "the due reminder says \"your pack\"");
      assert.ok(!body.includes(t(locale, "activationHeadline")), "the due reminder carries the activation headline");
    }
  });

  test(`${locale}: with a pack of their own beside the sample, the nudge points at the one they made`, () => {
    const [three] = planned(ID[locale][2]);
    assert.ok(three, "nothing was planned for them at all");
    assert.equal(three.kind, "activation");
    assert.equal(three.pack, OWN_PACK[ID[locale][2]], "the activation nudge is about the sample");
    assert.notEqual(three.pack, SAMPLE_PACK[ID[locale][2]]);
  });

  test(`${locale}: a student who studied today is not written to about saving the streak`, () => {
    const [four] = planned(ID[locale][3]);
    assert.ok(four, "nothing was planned for them at all");
    assert.equal(four.kind, "due");
    assert.equal(four.streak, 5);
    assert.equal(four.subject, t(locale, "subjectDue", { count: 3 }));
    assert.notEqual(four.subject, t(locale, "subjectStreak", { count: 3, streak: 5, next: 6 }));
  });

  test(`${locale}: a student who has not studied today still hears about the streak, word for word`, () => {
    const [five] = planned(ID[locale][4]);
    assert.ok(five, "nothing was planned for them at all");
    assert.equal(five.kind, "due");
    assert.equal(five.streak, 5);
    assert.equal(five.subject, t(locale, "subjectStreak", { count: 3, streak: 5, next: 6 }));
  });
}

test("the ten students are planned ten mails, the number they were planned before", () => {
  // One each on main too: the first two of each language got a different
  // message, not an extra one.
  assert.equal(report.wouldEmail.length, 10);
  for (const locale of ["en", "ko"] as const) {
    for (const id of ID[locale]) assert.equal(planned(id).length, 1, id.slice(0, 8));
  }
});

test("the push pass reads the same rule: the sample is not a pack that silences the no-pack nudge", () => {
  // Six subscriptions: students 1, 4 and 5 in each language. 4 and 5 have
  // cards due. 1 holds only the sample, signed up five days ago and has had
  // none of the three day-1/3/7 nudges, so the first is owed.
  assert.equal(report.pushSubscribed, 6);
  assert.equal(report.pushDue, 4);
  assert.equal(report.pushStreak, 0);
  assert.equal(report.pushNoPack, 2);
});

// ── the rule for a pack of one's own ──────────────────────────────────────

test("every locale's sample title is left out of the starters, and a pack beside it is not", () => {
  assert.equal(LOCALES.length, 10);
  for (const locale of LOCALES) {
    const rows = [
      { id: 1, user_id: "only-sample", title: SAMPLE_PACK_TITLES[locale], created_at: stamp(1) },
      { id: 2, user_id: "both", title: "Organic chemistry", created_at: stamp(6) },
      { id: 3, user_id: "both", title: SAMPLE_PACK_TITLES[locale], created_at: stamp(1) },
    ];
    const starters = queue.startersByUser(rows, new Set());
    assert.equal(starters.has("only-sample"), false, `${locale}: the sample is somebody's starter pack`);
    assert.equal(starters.get("both")?.id, 2, `${locale}: the sample outranks the pack they made`);
  }
});

test("a pack about sampling, a renamed sample and an untitled pack are the student's own", () => {
  const rows = [
    { id: 1, user_id: "a", title: "Sampling methods (sample pack notes)", created_at: stamp(1) },
    { id: 2, user_id: "b", title: "Photosynthesis", created_at: stamp(1) },
    { id: 3, user_id: "c", title: null, created_at: stamp(1) },
  ];
  const starters = queue.startersByUser(rows, new Set());
  assert.deepEqual([...starters.keys()].sort(), ["a", "b", "c"]);
  assert.deepEqual([...queue.ownPackHolders(rows, [])].sort(), ["a", "b", "c"]);
});

test("holding a pack means one they made or one they were added to, in every locale", () => {
  for (const locale of LOCALES) {
    const owned = [
      { id: 1, user_id: "only-sample", title: SAMPLE_PACK_TITLES[locale] },
      { id: 2, user_id: "maker", title: "Thermodynamics" },
      { id: 3, user_id: "maker", title: SAMPLE_PACK_TITLES[locale] },
      { id: 4, user_id: "joiner", title: SAMPLE_PACK_TITLES[locale] },
      { id: 5, user_id: "", title: "A row with nobody on it" },
    ];
    const holders = queue.ownPackHolders(owned, [{ pack_id: 2, user_id: "joiner" }, { pack_id: 2, user_id: "" }]);
    assert.deepEqual([...holders].sort(), ["joiner", "maker"], locale);
  }
});

test("a sample-only account passes the no-pack nudge's own four conditions and no others", () => {
  const holders = queue.ownPackHolders([{ id: 1, user_id: "s", title: SAMPLE_PACK_TITLES.en }], []);
  const ask = (over: Partial<Parameters<typeof queue.noPackNudge>[0]>) =>
    queue.noPackNudge({ holdsPack: holders.has("s"), createdAt: stamp(3), lastSent: null, today: NOW, ...over });
  assert.equal(ask({}), true);
  // The cap and the cadence are the ones the nudge already had.
  assert.equal(ask({ lastSent: stamp(1) }), false, "a second mail to an account already written to");
  // stamp(0), not NOW.toISOString(): between local midnight and the UTC one the
  // ISO string still carries yesterday's date, and the test read a signup "today"
  // as one from the day before.
  assert.equal(ask({ createdAt: stamp(0) }), false, "on the day they signed up");
  assert.equal(ask({ createdAt: stamp(40) }), false, "past the fortnight");
});

// ── studied today ─────────────────────────────────────────────────────────

test("studied today is today's key or the day after it, and nothing else", () => {
  const tomorrow = daysBefore(NOW, -1);
  assert.equal(queue.studiedTodayOn([TODAY], TODAY), true);
  assert.equal(queue.studiedTodayOn([ago(3), tomorrow], TODAY), true, "a browser east of the server");
  assert.equal(queue.studiedTodayOn([ago(1), ago(2)], TODAY), false);
  assert.equal(queue.studiedTodayOn([], TODAY), false);
  assert.equal(queue.studiedTodayOn([daysBefore(NOW, -2)], TODAY), false);
});

test("the push pass and the mail ask one definition of studied today", () => {
  const send = withoutComments(readFileSync(join(ROOT, "lib/push-send.ts"), "utf8"));
  const cron = withoutComments(readFileSync(join(ROOT, "app/api/cron/reminders/route.ts"), "utf8"));
  assert.equal(send.match(/studiedTodayOn\(/g)?.length, 1, "lib/push-send.ts no longer asks studiedTodayOn exactly once");
  assert.ok(!/days\.includes\(/.test(send), "lib/push-send.ts keeps a private copy of the rule");
  assert.match(cron, /studiedTodayOn\(/);
  // Decided once per student and handed to both the choice of message and its
  // wording, so the two cannot disagree about the same evening.
  const call = send.slice(send.indexOf("await pushNotificationFor("));
  assert.match(call.slice(0, call.indexOf("});")), /\bstudiedToday\b/, "the due push is not told the student studied today");
});

// The rehearsal above stops at `continue` before the send, so nothing in it
// reads the one call that mails a student. `studiedToday` is optional on
// sendReminderEmail: with it deleted from that call the route still compiles,
// the subject (built apart, and still told) says the streak is safe, and the
// body under it says not to break it.
const CRON = withoutComments(readFileSync(join(ROOT, "app/api/cron/reminders/route.ts"), "utf8"));

/** The arguments of the one call to `name(` in the cron, parenthesis to parenthesis. */
function onlyCall(name: string): string {
  const calls = CRON.split(new RegExp(`(?<![\\w.])${name}\\(`));
  // A `function name(` is a definition, not a call.
  const made = calls.slice(1).filter((_, i) => !/\bfunction\s+$/.test(calls[i]));
  assert.equal(made.length, 1, `the cron calls ${name}( ${made.length} times; this pin reads exactly one`);
  let depth = 1;
  let end = 0;
  for (; end < made[0].length && depth > 0; end++) {
    if (made[0][end] === "(") depth++;
    else if (made[0][end] === ")") depth--;
  }
  assert.equal(depth, 0, `${name}( never closes`);
  return made[0].slice(0, end - 1);
}

// Handed over as the variable itself: `studiedToday: false` names the word too.
const HANDED_ON = /[{,]\s*studiedToday\s*[,}]/;

test("the reminder mail that is really sent is told the student studied today", () => {
  assert.match(onlyCall("sendReminderEmail"), HANDED_ON, "sendReminderEmail is not handed studiedToday: the body says don't break a streak that is safe");
});

test("the subject of that mail is told the same thing", () => {
  assert.match(onlyCall("buildSubject"), HANDED_ON, "buildSubject is not handed studiedToday");
});

test("the one studiedToday both are handed comes from studiedTodayOn", () => {
  assert.equal(CRON.match(/\bconst studiedToday\b/g)?.length, 1, "studiedToday is declared more or less than once in the cron");
  assert.match(CRON, /\bconst studiedToday = studiedTodayOn\(/);
});

test("study days are read for a student who holds a pack with nothing due, not only for one with cards due", () => {
  // Narrowed to `due.keys()`, a pack holder with no card due today has no study
  // days: a streak of 0 and studiedToday false, whatever they did this morning.
  const asked = onlyCall("studyDaysFor");
  assert.match(asked, /^\s*admin\s*,/);
  assert.match(asked, /\.\.\.due\.keys\(\)/, "students with cards due are no longer asked for");
  assert.match(asked, /\.\.\.dueRead\.packUsers\b/, "pack holders with nothing due are no longer asked for");
});

for (const locale of ["en", "ko"] as const) {
  test(`${locale}: with a streak kept today, the subject and the first line come from the plain pool`, async () => {
    const tr = (key: string, vars?: Record<string, string | number>) => t(locale, key, vars);
    const ctx = { due: 3, streak: 5, locale, studiedToday: true };
    const streakPool = ["subjectStreak", "subjectStreakNext", "subjectStreakShort"].map((k) => tr(k, { count: 3, streak: 5, next: 6 }));
    const plainPool = ["subjectDue", "subjectForget", "subjectReady"].map((k) => tr(k, { count: 3 }));
    const picks = [0, 0.34, 0.67, 0.99];
    try {
      for (const r of picks) {
        Math.random = () => r;
        const subject = await reminders.buildSubject(ctx);
        assert.ok(plainPool.includes(subject), subject);
        assert.ok(!streakPool.includes(subject), subject);
        const push = await pushSend.pushNotificationFor("due", ctx);
        assert.ok(plainPool.includes(push.title), push.title);
      }
    } finally {
      Math.random = () => 0;
    }
    const streakLine = tr("streakLine", { streak: 5 });
    const html = reminders.emailHtml(ctx, "tok", tr);
    const text = reminders.emailText(ctx, "tok", tr);
    assert.ok(text.includes(tr("freshLine")), "the text body lost its first line");
    assert.ok(!text.includes(streakLine), "the text body warns about a streak already kept");
    assert.ok(html.includes(tr("freshLine")), "the HTML body lost its first line");
    assert.ok(!html.includes(tr("streakLine", { streak: `<b style="color:#10B981">5</b>` })), "the HTML body warns about a streak already kept");
  });
}

/**
 * What main rendered, as digests taken on main (1fc4ca3d) before this file's
 * change was written: subject, HTML and text of the due reminder for three
 * cards, with and without a streak, in English and Korean, with Math.random
 * pinned to 0. A student who has not studied today must get those bytes.
 */
const MAIN_DIGESTS: Record<string, string> = {
  "en:5": "d31f0efba9c9884b454b4334ad825140b7e98ab66a597e117887a94ec9d7a25f",
  "en:0": "f48cb53596bf1562d99d8e1b4e99bac95aa0c023021804971287acef59d88aea",
  "ko:5": "3f590d606ef9a073de8f5da169ed2aa9bf18aa79cb8cd2bc272659b12bbe0a9a",
  "ko:0": "a538d02a38710326c924b1420a0b7f2717813097eaf45097ee1e5f5bd7636699",
};

for (const locale of ["en", "ko"] as const) {
  for (const streak of [5, 0]) {
    test(`${locale}, streak ${streak}: not studied today renders the bytes main rendered`, async () => {
      const tr = (key: string, vars?: Record<string, string | number>) => t(locale, key, vars);
      const digest = async (extra: { studiedToday?: boolean }) => {
        const ctx = { due: 3, streak, username: "Mina <3", locale, examDays: null, ...extra };
        const parts = [await reminders.buildSubject(ctx), reminders.emailHtml(ctx, "tok", tr), reminders.emailText(ctx, "tok", tr)];
        const push = await pushSend.pushNotificationFor("due", ctx);
        parts.push(JSON.stringify(push));
        return createHash("sha256").update(parts.join("\u0000")).digest("hex");
      };
      const unset = await digest({});
      if (process.env.REMINDER_TRUTH_PRINT) console.log(`digest ${locale}:${streak} ${unset}`);
      assert.equal(unset, MAIN_DIGESTS[`${locale}:${streak}`]);
      assert.equal(await digest({ studiedToday: false }), unset, "false and unset are two different mails");
    });
  }
}
