/**
 * `npx tsx scripts/card-repair-eval.ts <recorded.json> <out.json>` — run
 * lib/card-repair over generate streams that were already recorded, with no
 * model call, and write down what it did to every card.
 *
 * The input is an array of recorded runs, each `{ label, deltas }` where
 * `deltas` is the model's text as it arrived, `[msSinceRequest, text][]` (the
 * shape the w31/w32 live runs saved). Each run is replayed twice, delta by
 * delta, in arrival order:
 *
 * - **raw**, through `createJsonObjectStream` + `coerceCard`, which is how the
 *   screens counted cards before the repair existed;
 * - **repaired**, through `createCardRepairStream`, which is what the route
 *   sends and saves once the repair is wired in.
 *
 * For each run it records the raw and the repaired cards side by side (same,
 * trimmed or dropped), the first card's arrival in both replays (the delta
 * whose push completed it — the same clock the live runs used), whether the
 * repaired stream equals `repairCards` over the raw cards (the saved path),
 * and the repair's cost per card: the median over repeated replays of the
 * whole run through the repair stream, divided by its raw card count. That
 * cost includes parsing and re-serialising every line, so it is an upper bound
 * on what the route adds.
 *
 * It prints totals only, never a card: the output file feeds a blind grade,
 * and whoever runs this should not be reading the cards it is about to grade.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { createCardRepairStream, repairCards } from "../lib/card-repair";
import { createJsonObjectStream } from "../lib/jsonl-stream";
import { coerceCard, type Flashcard } from "../lib/pack-shape";

type Recorded = { label: string; deltas?: [number, string][] };

type CardOutcome = {
  i: number;
  question: string;
  answer: string;
  outcome: "same" | "trimmed" | "dropped";
  repaired?: string;
};

const REPS = 21;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function replayRaw(deltas: [number, string][]): { cards: Flashcard[]; firstCardMs: number | null } {
  const cards: Flashcard[] = [];
  let firstCardMs: number | null = null;
  let now = 0;
  const scan = createJsonObjectStream((obj) => {
    if ((obj as { t?: unknown }).t !== "card") return;
    const card = coerceCard(obj);
    if (!card) return;
    if (firstCardMs === null) firstCardMs = now;
    cards.push(card);
  });
  for (const [ms, text] of deltas) {
    now = ms;
    scan.push(text);
  }
  scan.flush();
  return { cards, firstCardMs };
}

function replayRepaired(deltas: [number, string][]): {
  cards: Flashcard[];
  firstCardMs: number | null;
  trimmed: number;
  dropped: number;
} {
  const cards: Flashcard[] = [];
  let firstCardMs: number | null = null;
  let now = 0;
  const stream = createCardRepairStream((line) => {
    const item = JSON.parse(line) as { t?: string; question?: string; answer?: string };
    if (item.t !== "card") return;
    if (firstCardMs === null) firstCardMs = now;
    cards.push({ question: String(item.question), answer: String(item.answer) });
  });
  for (const [ms, text] of deltas) {
    now = ms;
    stream.push(text);
  }
  stream.flush({ cutOff: false });
  return { cards, firstCardMs, trimmed: stream.trimmed, dropped: stream.dropped };
}

function msPerCard(deltas: [number, string][], cards: number): number {
  const runs: number[] = [];
  for (let r = 0; r < REPS + 1; r++) {
    const t0 = performance.now();
    const stream = createCardRepairStream(() => {});
    for (const [, text] of deltas) stream.push(text);
    stream.flush({ cutOff: false });
    const t = performance.now() - t0;
    if (r > 0) runs.push(t); // the first run warms the JIT and is not counted
  }
  return median(runs) / Math.max(1, cards);
}

/** Line the raw cards up against the repaired ones: a trim keeps the answer, a drop leaves a gap. */
function align(raw: Flashcard[], repaired: Flashcard[]): CardOutcome[] {
  const out: CardOutcome[] = [];
  let j = 0;
  raw.forEach((card, i) => {
    const next = repaired[j];
    if (next && next.answer === card.answer) {
      j++;
      if (next.question === card.question) out.push({ i, ...card, outcome: "same" });
      else out.push({ i, ...card, outcome: "trimmed", repaired: next.question });
    } else {
      out.push({ i, ...card, outcome: "dropped" });
    }
  });
  if (j !== repaired.length) throw new Error(`repaired stream has ${repaired.length - j} card(s) the raw stream does not`);
  return out;
}

function main(): void {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) throw new Error("usage: npx tsx scripts/card-repair-eval.ts <recorded.json> <out.json>");
  const recorded = JSON.parse(readFileSync(input, "utf8")) as Recorded[];
  const repairSource = readFileSync(join(import.meta.dirname, "..", "lib", "card-repair.ts"));

  const runs = recorded
    .filter((r) => Array.isArray(r.deltas) && r.deltas.length > 0)
    .map((r) => {
      const deltas = r.deltas as [number, string][];
      const raw = replayRaw(deltas);
      const rep = replayRepaired(deltas);
      const saved = repairCards(raw.cards);
      const streamEqualsSaved = JSON.stringify(saved) === JSON.stringify(rep.cards);
      return {
        label: r.label,
        rawCards: raw.cards.length,
        repairedCards: rep.cards.length,
        trimmed: rep.trimmed,
        dropped: rep.dropped,
        rawFirstCardMs: raw.firstCardMs,
        repairedFirstCardMs: rep.firstCardMs,
        streamEqualsSaved,
        repairMsPerCard: msPerCard(deltas, raw.cards.length),
        cards: align(raw.cards, rep.cards),
      };
    });

  writeFileSync(
    output,
    JSON.stringify(
      {
        input,
        generatedAt: new Date().toISOString(),
        repairSha256: createHash("sha256").update(repairSource).digest("hex"),
        reps: REPS,
        runs,
      },
      null,
      1,
    ),
  );
  for (const r of runs) {
    console.log(
      `${r.label}: cards ${r.rawCards} -> ${r.repairedCards} (trimmed ${r.trimmed}, dropped ${r.dropped}), ` +
        `first card ${r.rawFirstCardMs} -> ${r.repairedFirstCardMs} ms, stream==saved ${r.streamEqualsSaved}, ` +
        `${r.repairMsPerCard.toFixed(4)} ms/card`,
    );
  }
}

main();
