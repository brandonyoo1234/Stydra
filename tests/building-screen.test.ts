/**
 * The /try building screen shows the pack it promised while it is written.
 *
 * About six seconds of the demo was a heading, "writing…" and one grey bar.
 * It now holds a placeholder for every card still to come (DEMO_CARDS in all)
 * and a step line that moves from reading the notes, to finding the facts, to
 * writing the cards. The clock moves the line, and the first card jumps it to
 * the last step.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import en from "../lib/i18n/dictionaries/en";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const DEMO = withoutComments(src("app/try/page.tsx"));

test("a placeholder stands in for every card still to come", () => {
  assert.match(DEMO, /const pendingCards = streaming \? Math\.max\(DEMO_CARDS - cards\.length, 1\) : 0;/);
  assert.match(DEMO, /Array\.from\(\{ length: pendingCards \}, [\s\S]{0,200}?className="skeleton rounded-xl"/);
});

test("the step line reads, then finds, then writes, and a card means writing", () => {
  assert.match(DEMO, /const BUILD_STEP_MS = \[\d+, \d+\] as const;/);
  assert.match(DEMO, /const buildStepShown = cards\.length > 0 \? BUILD_STEP_MS\.length : buildStep;/);
  const reading = DEMO.indexOf('t("growth.try.stepReading")');
  const facts = DEMO.indexOf('t("growth.try.stepFacts")');
  const writing = DEMO.indexOf('t("growth.try.stepWriting")');
  assert.ok(reading > 0 && reading < facts && facts < writing, "the steps are out of order");
  // Every run starts at the first step: both places the stream goes up reset it.
  const starts = [...DEMO.matchAll(/setStreaming\(true\)/g)].map((m) => m.index ?? 0);
  assert.equal(starts.length, 2);
  for (const at of starts) {
    assert.match(DEMO.slice(at - 40, at), /setBuildStep\(0\);\s*$/, "a run starts on a stale step");
  }
  assert.equal("writing" in en.growth.try, false, "the old one-word line is back");
});
