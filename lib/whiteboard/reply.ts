/**
 * The whiteboard riding on a tutor reply (w67): the one prompt rule that asks
 * for it, the split that takes it off the reply, and the shapes the routes
 * answer with. Server-safe and React-free; the gating itself (who gets the
 * whole board) is `boardAllowance` and `logBoard` in lib/rate-limit.ts, and
 * `gateBoard` below only puts their answers in order.
 *
 * No extra model call: the same request writes its reply and then, on its own
 * last line, `BOARD: {json}`. Everything from that line on is removed from the
 * reply whatever happens to the JSON, so a student never reads it.
 */
import { validateBoard } from "./validate";
import type { CheckedBoard, CheckedStep } from "./types";

/** Output tokens added to a turn's ceiling when the screen asked for a board. */
export const BOARD_EXTRA_TOKENS = 700;

/** Past this the text after `BOARD:` is not read at all. */
export const BOARD_JSON_CHARS = 16_000;

/** What /api/chat and /api/solve add to their answer when there is a board. */
export type BoardWire = { v: 1; steps: CheckedStep[] };

export type BoardFields = {
  board: BoardWire;
  /** Free after the first full board: `board.steps` holds only step 1. */
  boardLocked?: true;
  /** Steps in the full board, always >= board.steps.length. */
  boardSteps: number;
};

/** Minified copies of tests/fixtures/whiteboard/algebra-linear.json and triangle-right-pythagoras.json. */
export const BOARD_EXAMPLES: readonly string[] = [
  '{"v":1,"steps":[{"say":"We want x on its own, so first take 5 from both sides.","write":"3x + 5 = 20"},{"say":"Five minus five is gone, and twenty minus five is fifteen.","write":"3x = 15","draw":[{"kind":"underline","target":{"text":"15"}}]},{"say":"Now divide both sides by three.","write":"x = 15/3"},{"say":"So x is five. Check it: three fives are fifteen, plus five is twenty.","write":"x = 5","draw":[{"kind":"box"}]}]}',
  '{"v":1,"steps":[{"say":"Here is a right triangle with legs three and four. We want the long side, x.","draw":[{"kind":"triangle","vertices":["A","B","C"],"sides":[{"side":"AB","length":4},{"side":"BC","length":3},{"side":"CA","label":"x"}],"angles":[{"at":"B","deg":90}]},{"kind":"angle","at":"B"}]},{"say":"The longest side is opposite the right angle, so Pythagoras says this.","write":"x^2 = 3^2 + 4^2","draw":[{"kind":"highlight","target":{"ref":"CA"}}]},{"say":"Nine plus sixteen is twenty five.","write":"x^2 = 25"},{"say":"So x is the square root of twenty five, which is five.","write":"x = sqrt(25) = 5","draw":[{"kind":"box"}]}]}',
];

/**
 * The rule appended to /api/chat's system block and /api/solve's solution
 * text, only when the screen sent `board: true`. Field names are
 * lib/whiteboard/types.ts's, written out by hand.
 */
export function BOARD_RULE(kind: "chat" | "solve"): string {
  return [
    "WHITEBOARD: only when written working, a graph, a triangle or angle, a number line, a circle or a simple force diagram would help, add after your reply, as its very last line, BOARD: followed by one line of JSON {\"v\":1,\"steps\":[...]}. No code fence, nothing after it. Otherwise write no BOARD line at all.",
    "At most 6 steps. Each step: \"say\" is one short spoken sentence (at most 140 characters, in your reply's language) retelling that step, not new content; \"write\" is optional, one line of board maths at most 80 characters (a/b stacks a fraction, ^ a power, sqrt(...) a root, * is times); \"draw\" is an optional list of pieces.",
    "Pieces (\"kind\" plus these fields; ? is optional):",
    "triangle: vertices [base left, base right, apex], sides? [{side:\"AB\",length?,label?}], angles? [{at,deg?,label?}]",
    "angle: at, label?",
    "line: from, to, dashed?, label? | arrow: from, to, label?",
    "circle: radius, center?, label?, show? \"radius\"|\"diameter\"",
    "axes: x [min,max], y? [min,max], xLabel?, yLabel?, grid?",
    "plot: fn (in x: + - * / ^, sin cos tan sqrt abs log exp, pi), x? [min,max], label?, mark? [x values]",
    "numberline: from, to, step?, points? [{value,label?,open?}], shade? {from?,to?,fromOpen?,toOpen?}",
    "forces: body?, surface? \"none\"|\"floor\"|\"incline\", incline? (degrees), forces [{name, dir \"up\"|\"down\"|\"left\"|\"right\"|\"upslope\"|\"downslope\"|\"normal\" or degrees, size?, label?}]",
    "label: at, text",
    "highlight, underline, box: target? (omitted: this step's line; {step:n}; {text:\"15\"}; {ref:\"AB\"})",
    "Never coordinates or positions, only names and values. A ref is a vertex or side name, \"O\", a graph point \"(2, -1)\", a number on the number line, or a force or plot label. One figure per board.",
    ...(kind === "solve"
      ? ["One board step per numbered solution step; the last step boxes the final answer."]
      : []),
    "Examples:",
    ...BOARD_EXAMPLES.map((e) => `BOARD: ${e}`),
  ].join("\n");
}

/**
 * A reply split at its LAST line that starts `BOARD:`. Everything from that
 * line on leaves the prose, whether or not the JSON is any good. `json` is
 * the text after the marker (it may run over lines), a surrounding fence
 * taken off; null when there is none, it is empty, or it is past the cap.
 */
export function splitBoardReply(text: string): { prose: string; json: string | null } {
  const lines = text.split("\n");
  let at = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].trimStart().startsWith("BOARD:")) {
      at = i;
      break;
    }
  }
  if (at < 0) return { prose: text, json: null };
  // An earlier BOARD line is a board the model abandoned: the last one wins,
  // and the earlier one leaves the prose too, since a student never reads JSON.
  const prose = lines.slice(0, at).filter((l) => !l.trimStart().startsWith("BOARD:")).join("\n").trim();
  const first = lines[at].trimStart().slice("BOARD:".length);
  let json = [first, ...lines.slice(at + 1)].join("\n").trim();
  if (json.startsWith("```")) {
    const nl = json.indexOf("\n");
    json = nl < 0 ? json.slice(3).replace(/^json/, "") : json.slice(nl + 1);
  }
  if (json.endsWith("```")) json = json.slice(0, -3);
  json = json.trim();
  if (!json || json.length > BOARD_JSON_CHARS) return { prose, json: null };
  return { prose, json };
}

/** The model's board JSON parsed and checked, or null. Never throws. */
export function boardFromModel(json: string | null): CheckedBoard | null {
  if (json === null) return null;
  try {
    return validateBoard(JSON.parse(json));
  } catch {
    return null;
  }
}

/** The whole board, as the routes answer it. */
export function fullBoard(checked: CheckedBoard): BoardFields {
  return { board: { v: 1, steps: checked.steps }, boardSteps: checked.steps.length };
}

/** Step 1 only, and how many there were: Free after its one full board. */
export function lockBoard(checked: CheckedBoard): BoardFields {
  return {
    board: { v: 1, steps: checked.steps.slice(0, 1) },
    boardLocked: true,
    boardSteps: checked.steps.length,
  };
}

/** What lib/rate-limit.ts's `boardAllowance` decided. */
export type BoardAllowance = "paid" | "full" | "first";

/**
 * Who gets what, in SPEC67 5's order. A free account's whole board stands on
 * its row having landed; a paid one's never waits on it. Never throws: any
 * failure is the locked board, never an error, because the turn succeeded.
 */
export async function gateBoard(
  checked: CheckedBoard,
  allowance: Promise<BoardAllowance>,
  log: () => Promise<boolean>,
): Promise<BoardFields> {
  const landed = async () => {
    try {
      return await log();
    } catch {
      return false;
    }
  };
  let allowed: BoardAllowance;
  try {
    allowed = await allowance;
  } catch {
    allowed = "first";
  }
  if (allowed === "paid") {
    await landed();
    return fullBoard(checked);
  }
  if (allowed === "full") return (await landed()) ? fullBoard(checked) : lockBoard(checked);
  await landed();
  return lockBoard(checked);
}

/** The steps' spoken lines, for a reply that was nothing but its board. */
export function sayLines(checked: CheckedBoard): string {
  return checked.steps.map((s) => s.say).join(" ").trim();
}

/**
 * A reply read by a route that asked for a board (SPEC67 3). The BOARD line
 * always leaves the text. A reply the ceiling cut keeps no board, and if its
 * BOARD line had started, the prose before it was whole, so it is not
 * reported as cut. A reply that was only its board is its steps' spoken lines.
 */
export function takeBoard(
  text: string,
  truncated: boolean,
): { text: string; truncated: boolean; checked: CheckedBoard | null } {
  if (!text) return { text, truncated, checked: null };
  const split = splitBoardReply(text);
  if (split.json === null && split.prose === text) return { text, truncated, checked: null };
  if (truncated) return { text: split.prose, truncated: false, checked: null };
  const checked = boardFromModel(split.json);
  return { text: split.prose || (checked ? sayLines(checked) : ""), truncated, checked };
}

/** The one log line a board turn writes: sizes and counts, never the student's text. */
export function boardLog(
  route: "chat" | "solve",
  payload: unknown,
  checked: CheckedBoard,
  drawn: BoardFields,
): { route: string; outTokens: number | null; steps: number; degraded: number; locked: boolean } {
  const usage = payload && typeof payload === "object" ? (payload as { usage?: unknown }).usage : null;
  const out = usage && typeof usage === "object" ? (usage as { output_tokens?: unknown }).output_tokens : null;
  return {
    route,
    outTokens: typeof out === "number" && Number.isFinite(out) ? out : null,
    steps: drawn.boardSteps,
    degraded: checked.steps.filter((s) => s.degraded).length,
    locked: drawn.boardLocked === true,
  };
}
