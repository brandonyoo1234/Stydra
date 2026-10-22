/**
 * The fixed board the landing page plays: the tutor's own whiteboard, drawn by
 * the same component /voice-tutor and /solve use, on a sample that never asks
 * a model for anything. A right triangle and Pythagoras, because the drawing
 * and the working are numbers and letters a reader of any of the ten locales
 * can follow. It passes `validateBoard` like any reply's board
 * (tests/landing-board.test.ts).
 */
export const LANDING_BOARD = {
  v: 1,
  steps: [
    {
      say: "Here is a right triangle with legs three and four. We want the long side, x.",
      draw: [
        {
          kind: "triangle",
          vertices: ["A", "B", "C"],
          sides: [
            { side: "AB", length: 4 },
            { side: "BC", length: 3 },
            { side: "CA", label: "x" },
          ],
          angles: [{ at: "B", deg: 90 }],
        },
        { kind: "angle", at: "B" },
      ],
    },
    {
      say: "The longest side is opposite the right angle, so Pythagoras says this.",
      draw: [{ kind: "highlight", target: { ref: "CA" } }],
      write: "x^2 = 3^2 + 4^2",
    },
    { say: "Nine plus sixteen is twenty five.", draw: [], write: "x^2 = 25" },
    {
      say: "So x is the square root of twenty five, which is five.",
      draw: [{ kind: "box" }],
      write: "x = sqrt(25) = 5",
    },
  ],
} as const;
