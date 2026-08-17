/**
 * A field you type into on a phone is never drawn under 16px.
 *
 * iOS Safari zooms the page in when focus lands in a form control smaller than
 * 16px, and it does not zoom back out when focus leaves. The app's viewport meta
 * deliberately allows pinch-zoom, so the only thing preventing that is one rule
 * in app/globals.css — and that rule named the types it covered:
 *
 *     input[type="text"], input[type="email"],
 *     input[type="password"], input[type="number"], textarea, select
 *
 * An attribute selector matches the attribute, not the effective type, which is
 * the third time this file has been the wrong shape for the same reason. The two
 * exam date pickers are `type="date"` — `text-xs` on the dashboard's pack card,
 * `text-sm` on the study screen — and neither was named. A student setting an
 * exam date on an iPhone tapped a twelve-pixel field, the whole dashboard zoomed
 * to fit it, and it stayed zoomed after the picker closed. Every other field in
 * the app was covered, so nothing was visibly wrong until you were holding one.
 *
 * The rule below is not "the sheet still says `date`". It is the thing the sheet
 * is for: take every field in the tree, work out how big it renders at phone
 * widths — from the stylesheet if the stylesheet reaches it, from its own classes
 * if it does not — and require the answer to be at least 16px. A field type
 * nobody has thought of yet is covered by that, and a rule that goes back to
 * naming types fails it.
 *
 * And the other direction, which is the reason the rule cannot simply be
 * `input { font-size: 16px !important }`: a floor must not become a cap. Two of
 * these fields are drawn at heading size — the pack title on /upload and on the
 * study screen, an `<input>` standing in for the <h1> beside it — and flooring
 * those would shrink the title to body copy the moment the student tapped it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sources, src, tag, blockEnd, closeParen } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

/** The sheet the browser paints with — a commented-out rule is not a rule. */
const CSS = withoutCssComments(src("app/globals.css"));

// ── The stylesheet half ──────────────────────────────────────────────────────

type Rule = { selector: string; body: string; media: string[] };

/**
 * Every style rule in the sheet, with the media conditions it sits under.
 *
 * At-rules are walked into rather than skipped, because the rule this file is
 * about lives inside one and its condition is half of what it claims.
 */
function styleRules(css: string, media: string[] = [], out: Rule[] = []): Rule[] {
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    // `@import "…";` ends without a block; without this the statement glues
    // itself to the front of the next rule's selector.
    if (c === ";" || c === "}") { start = i + 1; continue; }
    if (c !== "{") continue;
    const head = css.slice(start, i).replace(/\s+/g, " ").trim();
    const end = blockEnd(css, i);
    const body = css.slice(i + 1, end - 1);
    if (head.startsWith("@media")) styleRules(body, [...media, head.slice(6).trim()], out);
    else if (head.startsWith("@")) styleRules(body, media, out);
    else out.push({ selector: head, body, media });
    i = end - 1;
    start = end;
  }
  return out;
}

/** A selector list split on its top-level commas — the ones inside `:not()` are not separators. */
function selectorList(list: string): string[] {
  const out: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === "(") depth++;
    else if (list[i] === ")") depth--;
    else if (list[i] === "," && depth === 0) { out.push(list.slice(start, i).trim()); start = i + 1; }
  }
  out.push(list.slice(start).trim());
  return out.filter(Boolean);
}

/**
 * The rules that put a floor under field text at narrow widths: a `font-size`
 * declared inside a width-conditioned `@media`. Found by what it does, so
 * splitting it in two or moving it down the file changes nothing here.
 */
const FLOOR_RULES = styleRules(CSS).filter(
  (r) => /font-size\s*:/.test(r.body) && r.media.some((m) => /width\s*:/.test(m)),
);

const FLOOR_SELECTORS = FLOOR_RULES.flatMap((r) => selectorList(r.selector));

/** The floor in px, or 0 if the sheet no longer states one. */
const FLOOR_PX = Math.min(
  ...FLOOR_RULES.map((r) => Number(/font-size\s*:\s*(\d+(?:\.\d+)?)px/.exec(r.body)?.[1] ?? 0)),
  ...(FLOOR_RULES.length === 0 ? [0] : []),
);

/**
 * Does the floor rule apply at a viewport `width` px wide? Every condition the
 * rule carries has to hold, and a condition this cannot read counts as no —
 * an unreadable media query is not a guarantee.
 */
function appliesAtWidth(width: number): boolean {
  return FLOOR_RULES.some((r) => r.media.every((cond) => {
    let held = false;
    for (const m of cond.matchAll(/\(\s*(min|max)-width\s*:\s*(\d+(?:\.\d+)?)px\s*\)/g)) {
      const px = Number(m[2]);
      if (m[1] === "max" ? width > px : width < px) return false;
      held = true;
    }
    return held;
  }));
}

// ── The tree half ────────────────────────────────────────────────────────────

/** Tailwind's `text-*` scale in px, at the 16px root this app uses. */
const TEXT_PX: Record<string, number> = {
  xs: 12, sm: 14, base: 16, lg: 18, xl: 20,
  "2xl": 24, "3xl": 30, "4xl": 36, "5xl": 48, "6xl": 60, "7xl": 72, "8xl": 96, "9xl": 128,
};

/** Tailwind's breakpoints, as the narrowest viewport each one starts at. */
const BREAKPOINT_PX: Record<string, number> = { sm: 640, md: 768, lg: 1024, xl: 1280, "2xl": 1536 };

/**
 * The input types that are not typed into: they draw their own control, and a
 * font-size on one changes nothing a student can see. Everything else — text,
 * email, date, search, tel, url, and the type nobody has added yet — is a field
 * somebody puts a caret in, which is what Safari zooms for.
 *
 * Stated here rather than read out of the stylesheet on purpose. Reading it back
 * would make the sheet's exclusion list agree with itself, and a `[type="date"]`
 * quietly added to it would then be a rule this file could not see.
 */
const NOT_TYPED_INTO = new Set([
  "checkbox", "radio", "file", "submit", "button", "reset", "image", "range", "color", "hidden",
]);

/** The class list on an opening tag, including the parts of an expression. */
function classesOf(openTag: string): string {
  const at = openTag.indexOf("className=");
  if (at === -1) return "";
  const rest = openTag.slice(at + "className=".length);
  if (rest.startsWith('"')) return rest.slice(1, rest.indexOf('"', 1));
  if (!rest.startsWith("{")) return "";
  // `className={cn("a", cond ? "b" : "c")}` — every literal in it, because any
  // of them can be the one carrying the size.
  const expr = rest.slice(0, blockEnd(rest, 0));
  return [...expr.matchAll(/"([^"]*)"|`([^`]*)`/g)].map((m) => m[1] ?? m[2]).join(" ");
}

/** Every `text-*` size on a tag, as [px, narrowest viewport it applies at]. */
function declaredSizes(classes: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of classes.matchAll(/(?:^|\s)((?:[a-z0-9]+:)*)text-([a-z0-9]+)(?![\w-])/g)) {
    const px = TEXT_PX[m[2]];
    if (px === undefined) continue;           // text-center, text-balance, a colour
    const variants = m[1].split(":").filter(Boolean);
    // A `hover:` or `placeholder:` size is not the size the field rests at.
    if (variants.some((v) => !(v in BREAKPOINT_PX))) continue;
    out.push([px, Math.max(0, ...variants.map((v) => BREAKPOINT_PX[v]))]);
  }
  return out;
}

type Field = {
  rel: string; line: number; tag: string; type: string | null;
  classes: string; sizes: [number, number][];
};

/**
 * Every form field in the tree, one entry per type it can take — because
 * `type={showPassword ? "text" : "password"}` is two fields as far as a
 * `[type="…"]` selector is concerned, and the floor has to reach both.
 */
const FIELDS: Field[] = [];
for (const [rel, raw] of sources()) {
  if (!rel.endsWith(".tsx")) continue;
  const code = withoutComments(raw);
  for (let i = 0; i < code.length; i++) {
    if (code[i] !== "<" || !/[A-Za-z]/.test(code[i + 1] ?? "")) continue;
    const opening = tag(code, i);
    i += opening.length - 1;
    const name = /^<([a-z]+)/.exec(opening)?.[1] ?? "";
    if (name !== "input" && name !== "textarea" && name !== "select") continue;
    const classes = classesOf(opening);
    const base = {
      rel, line: code.slice(0, i).split("\n").length,
      tag: name, classes, sizes: declaredSizes(classes),
    };
    if (name !== "input") { FIELDS.push({ ...base, type: null }); continue; }
    const literal = /\btype="([^"]+)"/.exec(opening)?.[1];
    const expr = /\btype=\{([^}]*)\}/.exec(opening)?.[1];
    if (literal) FIELDS.push({ ...base, type: literal });
    else if (expr) for (const v of [...expr.matchAll(/"([a-z]+)"/g)].map((m) => m[1])) FIELDS.push({ ...base, type: v });
    else FIELDS.push({ ...base, type: null });   // no type= at all: a text field
  }
}

/** The fields a student puts a caret in — the ones Safari zooms for. */
const TYPED = FIELDS.filter((f) => f.type === null || !NOT_TYPED_INTO.has(f.type));

/** Does one simple selector — a tag, `[type="x"]` or `.class` — match `f`? */
function matchesSimple(sel: string, f: Field): boolean {
  const attr = /^\[type="([^"]*)"\]$/.exec(sel);
  if (attr) return f.type === attr[1];
  if (sel.startsWith(".")) return new RegExp(`(?:^|\\s)${sel.slice(1)}(?:$|\\s)`).test(f.classes);
  return sel === f.tag;
}

/** Does the floor rule reach `f`? A `:not()` is read, not skipped. */
function floorReaches(f: Field): boolean {
  return FLOOR_SELECTORS.some((s) => {
    const at = s.indexOf(":not(");
    const head = (at === -1 ? s : s.slice(0, at)).trim();
    if (head && !matchesSimple(head, f)) return false;
    if (at >= 0 && selectorList(s.slice(at + 5, closeParen(s, at + 4) - 1)).some((part) => matchesSimple(part, f))) return false;
    return true;
  });
}

/** The size `f` renders at on the narrowest phone, before the floor. */
const ownSizeAtPhone = (f: Field) => f.sizes.filter(([, from]) => from === 0).map(([px]) => px).at(-1) ?? 16;

/** The largest size `f` asks for anywhere the floor rule is in force. */
const ownLargestUnderFloor = (f: Field) =>
  Math.max(16, ...f.sizes.filter(([, from]) => appliesAtWidth(Math.max(from, 320))).map(([px]) => px));

const where = (f: Field) => `${f.rel}:${f.line} <${f.tag}${f.type ? ` type="${f.type}"` : ""}>`;

// ── The rule ─────────────────────────────────────────────────────────────────

test("no field a student types into is drawn under 16px on a phone", () => {
  const zooming = TYPED
    .filter((f) => (floorReaches(f) ? FLOOR_PX : ownSizeAtPhone(f)) < 16)
    .map((f) => `${where(f)} renders at ${floorReaches(f) ? FLOOR_PX : ownSizeAtPhone(f)}px`);
  assert.deepEqual(zooming, [],
    "tapping one of these on an iPhone zooms the whole page in to fit it, and Safari does not zoom " +
    "back out when the field is left. Either the field asks for 16px itself, or the floor in " +
    `app/globals.css has to reach it — today that rule is ${JSON.stringify(FLOOR_SELECTORS)}`);
});

test("the floor is not a cap on the fields drawn at heading size", () => {
  const shrunk = TYPED
    .filter((f) => floorReaches(f) && ownLargestUnderFloor(f) > FLOOR_PX)
    .map((f) => `${where(f)} asks for ${ownLargestUnderFloor(f)}px and gets ${FLOOR_PX}px`);
  assert.deepEqual(shrunk, [],
    "these are the pack titles — an <input> drawn as the heading it replaces. Flooring one shrinks " +
    "the title to body copy the moment the student taps it, on the phone only. A field above the " +
    "floor says so with `field-display`, which is what the rule steps aside for.");
});

test("the floor holds at every width a phone is", () => {
  // 320 is the narrowest phone still shipping; 768 is where the app's own
  // mobile breakpoints stop. A rule that covers only some of that range is a
  // rule the student falls out of by turning the handset sideways.
  const uncovered = [320, 360, 375, 390, 393, 414, 428, 768].filter((w) => !appliesAtWidth(w));
  assert.deepEqual(uncovered, [], "the media condition on the field floor does not reach these widths");
  assert.ok(FLOOR_PX >= 16, `the floor is ${FLOOR_PX}px — under 16px it is not a floor, it is the bug`);
  // And it is a phone rule, not a sheet-wide one: a floor that also applied on
  // a desktop would be capping every large field there instead.
  assert.equal(appliesAtWidth(1280), false, "the field floor now applies on desktop too");
});

test("the floor is written by excluding, and covers all three field tags", () => {
  // Shape, not just today's outcome. A list of types is a list that goes stale
  // in silence — that is exactly how `type="date"` came to be uncovered while
  // every other field on the screen was fine.
  assert.deepEqual(FLOOR_SELECTORS.filter((s) => /^input\[type="/.test(s)), [],
    "the field floor is naming input types again");
  assert.ok(FLOOR_SELECTORS.some((s) => s.startsWith("input:not(")),
    `no exclusion selector among ${JSON.stringify(FLOOR_SELECTORS)} — the next field type nobody thinks of gets nothing`);
  for (const t of ["textarea", "select"]) {
    assert.ok(FLOOR_SELECTORS.some((s) => s === t || s.startsWith(`${t}:`)),
      `<${t}> is not named in the field floor, and Safari zooms for one exactly as it does for an <input>`);
  }
});

test("the scan reads a field the way a browser would", () => {
  // The tree is all-passing once the sheet is fixed, and an all-passing tree
  // cannot tell a rule that holds from a rule that is looking at nothing. These
  // are the four shapes this app writes: a size class, a responsive pair, a
  // variant that is not a size, and no class at all.
  assert.deepEqual(declaredSizes("flex-1 rounded-xl text-xs outline-none"), [[12, 0]]);
  assert.deepEqual(declaredSizes("text-2xl sm:text-3xl font-bold"), [[24, 0], [30, 640]]);
  assert.deepEqual(declaredSizes("text-center text-balance placeholder:text-sm"), []);
  assert.deepEqual(declaredSizes("w-full font-semibold bg-transparent"), []);
  assert.equal(ownSizeAtPhone({ ...TYPED[0], sizes: [] }), 16, "a field with no size class inherits the 16px body");

  // And the inventory is really an inventory. Not a target — what was there
  // when the rule was written, so a scan that stops matching is noticed.
  assert.ok(TYPED.length >= 24, `only ${TYPED.length} typed-into fields found — did the scan stop matching?`);
  assert.ok(new Set(TYPED.map((f) => f.rel)).size >= 10, "one screen stopped being scanned");
  assert.ok(TYPED.some((f) => f.type === "date"), "the exam date pickers are the fields this rule was written for");
  assert.ok(TYPED.some((f) => f.type === null && f.tag === "input"),
    "no <input> without a type= attribute — those are the pack titles, and they are half the rule");
});
