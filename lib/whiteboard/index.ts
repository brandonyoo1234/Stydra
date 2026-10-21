/**
 * The tutor whiteboard's engine (w66): the model's board JSON in, a laid-out
 * board out. No AI call, and nothing evaluated but the safe grammar.
 */
import { layoutBoard } from "./layout";
import { validateBoard } from "./validate";
import type { LaidBoard } from "./types";

export { validateBoard } from "./validate";
export { layoutBoard } from "./layout";
export { evalExpr, parseExpr, sampleExpr } from "./expr";
export type { Expr } from "./expr";
export { solveTriangle } from "./triangle";
export { niceTicks } from "./ticks";
export * from "./types";

/** Validate, then lay out; null when the JSON is not a board at all. */
export function boardFrom(raw: unknown): LaidBoard | null {
  const checked = validateBoard(raw);
  return checked ? layoutBoard(checked) : null;
}
