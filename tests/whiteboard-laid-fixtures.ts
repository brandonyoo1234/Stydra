/**
 * Hand-laid boards for the whiteboard renderer's tests (w66).
 *
 * Written by hand, not by lib/whiteboard/layout.ts: the renderer draws only
 * `LaidBoard`s, and these pin exactly what it is handed, so its tests do not
 * move when the layout's numbers do. Each one carries something the renderer
 * has to get right:
 *
 *   ALGEBRA ... lines only: a raised power, an accent underline, a stacked
 *               fraction (numerator, bar, denominator) in a tall row, a box.
 *   GRAPH ..... a figure (axes, a curve, a dashed asymptote, a filled and an
 *               open dot, a tinted highlight) and a lines layer that shifts
 *               up one row on step 3.
 *   ONE_STEP .. a single plain step: both step buttons are disabled.
 *   TRIANGLE .. a figure drawn not to scale.
 */
import type { LaidBoard } from "../lib/whiteboard/types";

export const ALGEBRA: LaidBoard = {
  v: 1,
  width: 360,
  height: 200,
  figure: null,
  lines: { x: 16, y: 16, w: 328, h: 168 },
  notToScale: false,
  steps: [
    {
      n: 1,
      say: "Line it up as a x squared plus b x plus c equals zero.",
      plain: false,
      shift: 0,
      pieces: [
        {
          id: "s1w",
          kind: "write",
          layer: "lines",
          strokes: [
            { t: "text", x: 16, y: 44, size: 20, text: "2x", ink: "ink", anchor: "start", w: 24.8 },
            { t: "text", x: 40.8, y: 35, size: 13, text: "2", ink: "ink", anchor: "start", w: 8.06 },
            { t: "text", x: 50, y: 44, size: 20, text: " − 3x − 2 = 0", ink: "ink", anchor: "start", w: 128.4 },
          ],
        },
      ],
    },
    {
      n: 2,
      say: "Take three from both sides.",
      plain: false,
      shift: 0,
      pieces: [
        {
          id: "s2w",
          kind: "write",
          layer: "lines",
          strokes: [{ t: "text", x: 16, y: 78, size: 20, text: "2x = 15", ink: "ink", anchor: "start", w: 76.4 }],
        },
        {
          id: "s2p1",
          kind: "underline",
          layer: "lines",
          strokes: [{ t: "path", d: "M 68 84 Q 82 87 96 84", ink: "accent", weight: "normal", len: 28.4 }],
        },
      ],
    },
    {
      n: 3,
      say: "Divide by two.",
      plain: false,
      shift: 0,
      pieces: [
        {
          id: "s3w",
          kind: "write",
          layer: "lines",
          strokes: [
            { t: "text", x: 16, y: 130, size: 20, text: "x = ", ink: "ink", anchor: "start", w: 43.2 },
            { t: "text", x: 72, y: 118, size: 16, text: "15", ink: "ink", anchor: "middle", w: 19.84 },
            { t: "path", d: "M 60 124 L 84 124", ink: "ink", weight: "normal", len: 24 },
            { t: "text", x: 72, y: 141, size: 16, text: "2", ink: "ink", anchor: "middle", w: 9.92 },
          ],
        },
      ],
    },
    {
      n: 4,
      say: "So x is seven and a half.",
      plain: false,
      shift: 0,
      pieces: [
        {
          id: "s4w",
          kind: "write",
          layer: "lines",
          strokes: [{ t: "text", x: 16, y: 176, size: 20, text: "x = 7.5", ink: "ink", anchor: "start", w: 72.4 }],
        },
        {
          id: "s4p1",
          kind: "box",
          layer: "lines",
          strokes: [{ t: "path", d: "M 10 154 L 98 154 L 98 182 L 10 182 Z", ink: "accent", weight: "bold", len: 232 }],
        },
      ],
    },
  ],
};

export const GRAPH: LaidBoard = {
  v: 1,
  width: 360,
  height: 480,
  figure: { x: 16, y: 16, w: 328, h: 232 },
  lines: { x: 16, y: 260, w: 328, h: 204 },
  notToScale: false,
  steps: [
    {
      n: 1,
      say: "Draw the axes.",
      plain: false,
      shift: 0,
      pieces: [
        {
          id: "s1p1",
          kind: "axes",
          layer: "figure",
          strokes: [
            { t: "path", d: "M 16 132 L 344 132", ink: "soft", weight: "fine", len: 328 },
            { t: "path", d: "M 180 16 L 180 248", ink: "soft", weight: "fine", len: 232 },
            { t: "text", x: 220, y: 146, size: 12, text: "2", ink: "soft", anchor: "middle", w: 7.44 },
          ],
        },
        {
          id: "s1w",
          kind: "write",
          layer: "lines",
          strokes: [
            { t: "text", x: 16, y: 290, size: 20, text: "y = x", ink: "ink", anchor: "start", w: 54.8 },
            { t: "text", x: 70.8, y: 281, size: 13, text: "2", ink: "ink", anchor: "start", w: 8.06 },
            { t: "text", x: 16, y: 324, size: 20, text: "− 4", ink: "ink", anchor: "start", w: 31.2 },
          ],
        },
      ],
    },
    {
      n: 2,
      say: "Plot the curve; it crosses at minus two and two.",
      plain: false,
      shift: 0,
      pieces: [
        {
          id: "s2p1",
          kind: "plot",
          layer: "figure",
          strokes: [
            { t: "path", d: "M 100 20 Q 180 260 260 20", ink: "accent", weight: "normal", len: 300 },
            { t: "dot", cx: 140, cy: 132, r: 4, ink: "ink", open: false },
            { t: "dot", cx: 220, cy: 132, r: 4, ink: "accent", open: true },
          ],
        },
        {
          id: "s2p2",
          kind: "line",
          layer: "figure",
          strokes: [{ t: "path", d: "M 300 16 L 300 248", ink: "ink", weight: "fine", len: 232, dashed: true }],
        },
        {
          id: "s2w",
          kind: "write",
          layer: "lines",
          strokes: [
            { t: "text", x: 16, y: 358, size: 20, text: "x = −2", ink: "ink", anchor: "start", w: 66 },
            { t: "text", x: 16, y: 392, size: 20, text: "or x = 2", ink: "ink", anchor: "start", w: 86.8 },
          ],
        },
      ],
    },
    {
      n: 3,
      say: "Circle the root and name the vertex.",
      plain: false,
      shift: -34,
      pieces: [
        {
          id: "s3p1",
          kind: "highlight",
          layer: "figure",
          strokes: [
            {
              t: "path",
              d: "M 118 132 A 22 15 0 1 0 162 132 A 22 15 0 1 0 118 132 Z",
              ink: "accent",
              weight: "normal",
              len: 118,
              fill: "tint",
            },
          ],
        },
        {
          id: "s3p2",
          kind: "label",
          layer: "figure",
          strokes: [{ t: "text", x: 196, y: 236, size: 15, text: "vertex", ink: "ink", anchor: "start", w: 55.8 }],
        },
        {
          id: "s3w",
          kind: "write",
          layer: "lines",
          strokes: [
            { t: "text", x: 16, y: 426, size: 20, text: "The roots are", ink: "ink", anchor: "start", w: 140 },
            { t: "text", x: 16, y: 460, size: 20, text: "−2 and 2,", ink: "ink", anchor: "start", w: 100 },
            { t: "text", x: 16, y: 494, size: 20, text: "vertex (0, −4)", ink: "ink", anchor: "start", w: 150 },
          ],
        },
      ],
    },
  ],
};

export const ONE_STEP: LaidBoard = {
  v: 1,
  width: 360,
  height: 160,
  figure: null,
  lines: { x: 16, y: 16, w: 328, h: 128 },
  notToScale: false,
  steps: [
    {
      n: 1,
      say: "Speed is distance over time.",
      plain: true,
      shift: 0,
      pieces: [
        {
          id: "s1w",
          kind: "write",
          layer: "lines",
          strokes: [{ t: "text", x: 16, y: 42, size: 15, text: "Speed is distance over time.", ink: "ink", anchor: "start", w: 210 }],
        },
      ],
    },
  ],
};

export const TRIANGLE: LaidBoard = {
  v: 1,
  width: 360,
  height: 480,
  figure: { x: 16, y: 16, w: 328, h: 232 },
  lines: { x: 16, y: 260, w: 328, h: 204 },
  notToScale: true,
  steps: [
    {
      n: 1,
      say: "Here is the triangle.",
      plain: false,
      shift: 0,
      pieces: [
        {
          id: "s1p1",
          kind: "triangle",
          layer: "figure",
          strokes: [
            { t: "path", d: "M 72 220 L 288 220 L 72 58 Z", ink: "ink", weight: "normal", len: 648 },
            { t: "text", x: 60, y: 236, size: 15, text: "A", ink: "ink", anchor: "middle", w: 10.5 },
            { t: "text", x: 300, y: 236, size: 15, text: "B", ink: "ink", anchor: "middle", w: 10.5 },
            { t: "text", x: 66, y: 50, size: 15, text: "C", ink: "ink", anchor: "middle", w: 10.5 },
          ],
        },
      ],
    },
    {
      n: 2,
      say: "Mark the right angle.",
      plain: false,
      shift: 0,
      pieces: [
        {
          id: "s2p1",
          kind: "angle",
          layer: "figure",
          strokes: [{ t: "path", d: "M 72 206 L 86 206 L 86 220", ink: "ink", weight: "fine", len: 28 }],
        },
      ],
    },
  ],
};

export const ALL = { ALGEBRA, GRAPH, ONE_STEP, TRIANGLE } as const;
