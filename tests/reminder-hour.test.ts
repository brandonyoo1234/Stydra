/**
 * The hour the phone buzzes.
 *
 * This app has one scheduled job, and `vercel.json` fires it once a day in UTC.
 * It used to fire at 16:00, which is 01:00 in Seoul and midnight in Beijing.
 * Three comments in the sending path already reasoned carefully about that hour
 * — a Seoul student who studies past midnight writes *tomorrow's* day key, so
 * the streak read has to allow one day ahead or the push tells them a streak
 * they still hold has ended. Every one of those notes fixed what the message
 * *said*. None of them asked whether 1 a.m. is a time to send it.
 *
 * It matters more than it reads. The job does not only send mail: `runPushSends`
 * is not gated on the mail switch, deliberately, because the sending domain's
 * reputation is spent and push is the channel that still arrives. So the one
 * working way this product has of asking a student to come back is a phone
 * notification — and a phone notification at 1 a.m. is how an app loses
 * notification permission for good. Waking someone is not a smaller version of
 * reaching them; it is the opposite, and it is permanent.
 *
 * A fixed UTC hour cannot be evening everywhere, and a previous note in
 * .claude/million/SESSIONS.md concluded from that that the hour could not be
 * improved. The conclusion does not follow, because "evening everywhere" is not
 * the bar — "nobody asleep" is, and that one is reachable. The note compared
 * 16:00 against 11:00 only, saw 11:00 put Los Angeles at 03:00, and stopped.
 *
 * So this file states the bar as arithmetic instead of taste. Every locale the
 * app ships gets the offsets its readers actually live in; an hour is scored by
 * how many of those offsets it wakes. 14:00 UTC is on the efficient frontier and
 * 16:00 is not — 16:00 wakes four, including all three East Asian locales, which
 * is every zone the founder and the first users are in.
 *
 * Two zones still pay at 14:00, and the test names them rather than rounding
 * them away. If someone moves this hour again, the failure says who they just
 * woke up.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { LOCALES, type Locale } from "../lib/i18n/config";
import { src } from "./source-scan";

/**
 * Where a locale's readers are, as UTC offsets in standard time. One entry per
 * region where the language is a majority language — not every zone it is
 * spoken in, which would be every zone.
 *
 * Fractional offsets are real (UTC+5:30), so these are numbers, not integers.
 * DST only ever moves a northern-hemisphere offset later in the day, away from
 * the early-morning edge that decides the answer below, so standard time is the
 * conservative read and the one worth checking.
 */
const ZONES: Record<Locale, { label: string; offset: number }[]> = {
  en: [
    { label: "Los Angeles", offset: -8 },
    { label: "New York", offset: -5 },
    { label: "London", offset: 0 },
    { label: "Sydney", offset: +10 },
    { label: "Auckland", offset: +12 },
  ],
  es: [{ label: "Mexico City", offset: -6 }, { label: "Buenos Aires", offset: -3 }, { label: "Madrid", offset: +1 }],
  fr: [{ label: "Montreal", offset: -5 }, { label: "Paris", offset: +1 }],
  pt: [{ label: "São Paulo", offset: -3 }, { label: "Lisbon", offset: 0 }],
  de: [{ label: "Berlin", offset: +1 }],
  hi: [{ label: "Delhi", offset: +5.5 }],
  zh: [{ label: "Beijing", offset: +8 }],
  ja: [{ label: "Tokyo", offset: +9 }],
  ko: [{ label: "Seoul", offset: +9 }],
  si: [{ label: "Colombo", offset: +5.5 }],
};

/** Local hours a push is an intrusion rather than a nudge: midnight to 06:00. */
const ASLEEP_BEFORE = 6;

const localHour = (utcHour: number, offset: number) => (((utcHour + offset) % 24) + 24) % 24;

/** The zones an hour wakes, by label, deduplicated across locales that share one. */
function wakes(utcHour: number): string[] {
  const out = new Set<string>();
  for (const zones of Object.values(ZONES)) {
    for (const z of zones) {
      if (localHour(utcHour, z.offset) < ASLEEP_BEFORE) out.add(z.label);
    }
  }
  return [...out].sort();
}

/** The scheduled hour, read from the file Vercel actually obeys. */
const SCHEDULED = (() => {
  const vercel = JSON.parse(src("vercel.json")) as { crons?: { path: string; schedule: string }[] };
  const cron = (vercel.crons ?? []).find((c) => c.path === "/api/cron/reminders");
  assert.ok(cron, "the reminder job is not scheduled at all");
  const [minute, hour, ...rest] = cron.schedule.trim().split(/\s+/);
  assert.equal(rest.join(" "), "* * *", `not a plain daily schedule: ${cron.schedule}`);
  assert.match(minute, /^\d+$/, `the minute field is not a number: ${cron.schedule}`);
  assert.match(hour, /^\d+$/, `the hour field is not a single hour: ${cron.schedule}`);
  return Number(hour);
})();

test("every shipped locale has somewhere its readers are", () => {
  // Adding a locale without an entry here would silently shrink the population
  // the hour is chosen for, and the choice would still look checked.
  assert.deepEqual(Object.keys(ZONES).sort(), [...LOCALES].sort());
  for (const [locale, zones] of Object.entries(ZONES)) {
    assert.ok(zones.length > 0, `${locale} ships with no reader anywhere`);
  }
});

test("the scheduled hour is on the efficient frontier", () => {
  // Not "the best hour" — there are ties, and which tie to take is a judgement
  // about where the users are. What is not a judgement is being beaten outright.
  const mine = wakes(SCHEDULED).length;
  const better = [...Array(24).keys()].filter((h) => wakes(h).length < mine);
  assert.deepEqual(
    better,
    [],
    `${SCHEDULED}:00 UTC wakes ${mine} zones; ${better.map((h) => `${h}:00 wakes ${wakes(h).length}`).join(", ")}`,
  );
});

test("the hour wakes only the two zones we chose to spend", () => {
  // The tie-break, written down. Among the hours that wake the fewest zones,
  // this is the one whose casualties are the zones with no shipped locale of
  // their own and no evidence of a single user — against Los Angeles and Mexico
  // City, which both have one. Move the hour and this line names the new bill.
  assert.deepEqual(wakes(SCHEDULED), ["Auckland", "Sydney"]);
});

test("nobody in East Asia is woken, which is the regression this fixes", () => {
  // Named on their own because they are not hypothetical: the founder, the
  // first accounts and three of the ten shipped locales are all here, and the
  // old hour put every one of them between midnight and 1 a.m.
  for (const label of ["Seoul", "Tokyo", "Beijing"]) {
    const zone = Object.values(ZONES).flat().find((z) => z.label === label);
    assert.ok(zone, `${label} fell out of the table`);
    const local = localHour(SCHEDULED, zone.offset);
    assert.ok(local >= ASLEEP_BEFORE, `${label} is woken at ${local}:00 local`);
  }
});

test("16:00 UTC, the hour this moved away from, is measurably worse", () => {
  // Kept so the reasoning cannot be lost to a revert that looks tidy.
  assert.deepEqual(wakes(16), ["Auckland", "Beijing", "Seoul", "Sydney", "Tokyo"]);
  assert.ok(wakes(16).length > wakes(SCHEDULED).length);
});
