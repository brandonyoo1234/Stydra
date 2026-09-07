/**
 * The emoji are decoration. A screen reader was reading them as content.
 *
 * Every glyph in this app is a picture next to a word: 🏠 beside "Home", 🔥
 * beside the streak count, 🥇 beside a rank. None of them says anything the
 * text beside it doesn't. Left in the accessibility tree they are announced by
 * their Unicode name, in English, on a screen that is otherwise translated —
 * so the bottom nav read out "house Home, high voltage Review, sparkles
 * Create, brain Quiz" on every single authenticated screen, and the profile
 * card said "12 fire".
 *
 * So the rule is mechanical and has no exceptions: **every emoji this app
 * renders is `aria-hidden`, and anything the picture was carrying on its own
 * gets words beside it.** Three of them were carrying something — the medals
 * that replace the rank number, the padlock that was the only sign an
 * achievement was locked, and the flame glued into `${streak}🔥` where there
 * was no element to hide — and those got `sr-only` text instead.
 *
 * An emoji reaches the screen two ways, so this file checks both:
 *
 *   1. Written into the markup — `<span>🔥</span>`. Checked directly: the tag
 *      it sits in, or one above it, has to carry `aria-hidden`.
 *   2. Held in data and rendered through a variable — `NAV_ITEMS[].icon`,
 *      `level.emoji`, `completionEmoji`. The literal is nowhere near the JSX,
 *      so the two halves are checked separately: emoji data has to live under
 *      a name containing icon/emoji/glyph, and any expression rendering such a
 *      name has to be hidden. The naming convention is the join between them —
 *      it is not decoration, it is what makes the second half findable.
 *
 * The dictionaries are out of scope for the emoji, which sit inside translated
 * sentences where there is no element to mark and hiding one would take the
 * sentence with it. The tick and its family are not — see the last test.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sources, tag, skipString, blockEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * The verdict marks. `Extended_Pictographic` is the property that defines what
 * an emoji is, and these are one code point outside it: U+2714 ✔ is in, U+2713
 * ✓ is not, and this app draws the plain ones — so every tick in it sat below
 * the rule above and was still being announced "check mark", in English, on a
 * screen that is otherwise translated. Exactly the bug this file was written
 * for, wearing a code point that dodged it.
 *
 * `×` U+00D7 is deliberately absent: it is a word in "re-watching at 2×", and
 * "times" is what it should be read as.
 */
const VERDICT = /[\u2713\u2715\u2717\u2718\u2248]/u;

/** One code point that renders as a picture. Matched per code point — see below. */
const EMOJI = new RegExp(`\\p{Extended_Pictographic}|${VERDICT.source}`, "u");

/**
 * The icon components a file imports, by the names it imports them under.
 *
 * A Phosphor icon renders an `<svg>`, so it is invisible to everything above:
 * `Extended_Pictographic` is a property of characters and there is no character
 * here, and the `ICON_BINDING` skip below waves these through by name because
 * they are not glyphs. Both readings are right, and between them the landing
 * page's comparison table — forty `<Check>` and `<Minus>` marks that were the
 * entire content of their cells, with no label, no title and no `aria-hidden`
 * — sat under every test in this file with nothing looking at it. Each of
 * those cells had a `textContent` of "": the block whose whole job is to say
 * how Stydra differs from Turbo AI told a screen reader that ten features
 * exist and nothing else.
 *
 * Read from the import rather than a hardcoded list, so an icon nobody here
 * has heard of is covered the day it is imported.
 *
 * Two modules, because the icons moved. `components/Icon.tsx` is the app's own
 * set now and Phosphor is gone from the source; reading only the Phosphor
 * import would have left this regex matching nothing anywhere — a file full of
 * rules with no sites to apply them to, green on an app it had stopped
 * reading. The Phosphor spelling stays because a dependency that is still in
 * package.json is a dependency somebody can import again tomorrow.
 *
 * Plus the locals an icon gets re-bound to on the way to being rendered. A row
 * of a `{ icon: Lightning, title, desc }` array is drawn by `const Icon = s.icon`
 * and then `<Icon …/>`, and `Icon` appears in no import statement — reading the
 * import alone left six of those on the landing page and in ScrollStory, which
 * is how they were found: the source said clean and the rendered page still had
 * six `<svg>`s nothing would announce. Capitalised only, because JSX reads a
 * lowercase tag as a DOM element and `<icon>` is not this.
 */
function iconTags(source: string): Set<string> {
  const names = new Set<string>();
  for (const m of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"(?:@phosphor-icons\/react|@\/components\/Icon)"/g)) {
    for (const raw of m[1].split(",")) {
      const n = raw.trim().replace(/^type\s+/, "");
      // `import { Icon, type IconName }` brings in one tag and one type. A
      // type is never a JSX tag, and a tag that is never written is a site
      // this file would look for and never find.
      if (n && /^[A-Z]/.test(n) && !/Name$/.test(n)) names.add(n);
    }
  }
  for (const b of source.matchAll(/\b(?:const|let|var)\s+([A-Z]\w*)\s*=[^=]/g)) {
    if (ICON_NAME.test(b[1])) names.add(b[1]);
  }
  return names;
}

/**
 * The pictures spelled as elements rather than as components.
 *
 * `iconTags` above reads the Phosphor imports, so it finds `<Check>` and
 * `<Sparkle>` and every icon anybody imports tomorrow. It cannot find a
 * picture that was never imported from anywhere, and the rule below was
 * therefore keyed on how a graphic happened to be written: `<Check size={16}/>`
 * failed it, and a hand-written `<svg>` drawing the same thing on the line
 * above produced no site at all. Five of this app's six literal `<svg>`s carry
 * `aria-hidden` by convention; the sixth is the progress ring on the dashboard
 * and the signed-in home, and it reached a screen reader unnamed on every
 * authenticated session with this file green.
 *
 * Written out rather than derived, and unusually that is safe here: this is a
 * fact about HTML, not about this tree. These are the elements that paint and
 * have no text of their own, so they are the ones that need a name or a hiding
 * — and unlike a list of the app's own files, it does not go stale when
 * somebody adds a screen. `<video>` is deliberately absent: it wants captions,
 * not a name, and `ANNOTATED` is the wrong question to ask it.
 */
const GRAPHIC = new Set(["svg", "img", "canvas"]);

/**
 * The one picture that annotates itself.
 *
 * Every other tag in `icons` renders a bare `<svg>` and leaves the naming to
 * the call site, which is why the rule below reads the call site. This app's
 * own `components/Icon.tsx` does not: it is `aria-hidden` unless it is handed
 * a `label`, and handed one it is `role="img"` with that label as its name.
 * There is no third outcome, so the failure the rule exists to catch — a
 * picture reaching a screen reader unnamed — cannot be spelled with it.
 *
 * That is an exemption, so it is guarded rather than trusted: the `<svg>` in
 * that file is itself a site under `GRAPHIC` above, and the test below the
 * walker checks that its two annotations are the two halves of one condition
 * rather than two independent props that could drift apart.
 *
 * What the exemption does *not* cover is an icon that is the whole of a
 * control — a button with a mark in it and no words. `aria-hidden` is the
 * right answer beside a label and the wrong one alone, and the component
 * cannot tell which it is in. `lone icon` below is that rule.
 */
const SELF_NAMING = new Set(["Icon"]);

/** A picture is named, or it is hidden and something else does the talking. */
const ANNOTATED = /\baria-hidden\b|\baria-label\b|\balt=/;

/** Words in a cell: a translated string, hidden text, or a name on the mark. */
const WORDS = /sr-only|aria-label|\balt=|\bt\(/;

/** Does this cell render `<Name …`? Bounded, so `<Checkbox` is not `<Check`. */
const cellHas = (body: string, name: string) => new RegExp(`<${name}[\\s/>]`).test(body);

/** The naming convention that makes emoji data findable. */
const ICON_NAME = /\b\w*(icon|emoji|glyph)\w*\b/i;

/** …bound to a local, which is a definition rather than a render. */
const ICON_BINDING = /\b(const|let|var)\s+\w*(icon|emoji|glyph)\w*\b/i;

type Kind = "text" | "attr" | "data" | "render" | "iconName" | "cellWords";
type Site = { where: string; kind: Kind; text: string; ok: boolean };

/** The nearest enclosing open tag, and everything above it. */
type Frame = { name: string; open: string; body: number; at: number };

/**
 * Walk one file's JSX, keeping the chain of open tags, and report every place
 * an emoji could reach the screen.
 *
 * Line-based scanning does not work here. `SharePackView.tsx` carries its
 * `aria-hidden` on the parent tag, a line above the glyph, and a wrapper three
 * levels up is just as valid — `aria-hidden` is inherited by everything below
 * it. Only the ancestor chain answers the question.
 */
function scan(rel: string, raw: string): { sites: Site[]; depth: number; underflow: number } {
  const s = withoutComments(raw);
  const icons = iconTags(s);
  const stack: Frame[] = [];
  const sites: Site[] = [];
  let underflow = 0;

  const at = (i: number) => `${rel}:${s.slice(0, i).split("\n").length}`;
  const inHidden = () => stack.some((f) => /\baria-hidden\b/.test(f.open));
  const prevNonSpace = (i: number) => {
    for (let j = i - 1; j >= 0; j--) if (!/\s/.test(s[j])) return s[j];
    return "";
  };

  for (let i = 0; i < s.length; i++) {
    const c = s[i];

    if (c === "<") {
      const m = /^<(\/?)([A-Za-z][\w.]*)/.exec(s.slice(i, i + 60));
      if (!m) continue;
      if (m[1]) {
        if (stack.length === 0) underflow++;
        const closed = stack.pop();
        // A data cell is where a picture *is* the datum, so it is the one place
        // an unnamed mark deletes information rather than adding noise. Cells
        // don't nest, so the frame just popped is the whole cell.
        if (closed && /^(td|th)$/.test(closed.name) && [...icons].some((n) => cellHas(s.slice(closed.body, i), n))) {
          sites.push({
            where: at(closed.at),
            kind: "cellWords",
            text: squash(s.slice(closed.at, i)),
            ok: WORDS.test(s.slice(closed.body, i)),
          });
        }
        const gt = s.indexOf(">", i);
        i = gt < 0 ? s.length : gt;
        continue;
      }
      // Three ways a `<` in a .tsx file is not a tag, and all three appear in
      // this codebase: `useRef<HTMLDivElement>` (glued to an identifier),
      // `<HTMLElement | null>` (no attribute could follow), and
      // `<T extends {…}>` in lib/upsert.ts (a type parameter, not a prop).
      if (/[\w$]/.test(s[i - 1] ?? "")) continue;
      const rest = s.slice(i + m[0].length);
      if (!/^\s*(>|\/|\{|[A-Za-z_])/.test(rest)) continue;
      if (/^\s*extends\b/.test(rest)) continue;

      const t = tag(s, i);
      if (EMOJI.test(t)) {
        // An emoji inside an opening tag is either a prop being passed down —
        // `completionEmoji="✅"`, which the receiving component renders and is
        // checked there — or it is in something like `aria-label`, where it
        // will be read out loud. Blank out the first kind and look at what is
        // left, rather than letting one well-named prop excuse the whole tag.
        let rest2 = t;
        for (const a of t.matchAll(/([\w-]+)\s*=\s*(["'`])/g)) {
          if (!ICON_NAME.test(a[1])) continue;
          const from = a.index! + a[0].length;
          const to = t.indexOf(a[2], from);
          rest2 = rest2.slice(0, from) + " ".repeat(Math.max(0, to - from)) + rest2.slice(to);
        }
        sites.push({ where: at(i), kind: "attr", text: squash(t), ok: inHidden() || !EMOJI.test(rest2) });
      }
      if ((icons.has(m[2]) && !SELF_NAMING.has(m[2])) || GRAPHIC.has(m[2])) {
        // Same rule the emoji live under, for a picture with no code point:
        // named, or hidden so the words beside it are what gets read. A
        // picture is a picture whichever way it is spelled — see `GRAPHIC`.
        sites.push({ where: at(i), kind: "iconName", text: squash(t), ok: inHidden() || ANNOTATED.test(t) });
      }
      if (!t.trimEnd().endsWith("/>")) stack.push({ name: m[2], open: t, body: i + t.length, at: i });
      i += t.length - 1;
      continue;
    }

    if (c === '"' || c === "'" || c === "`") {
      const end = skipString(s, i);
      const lit = s.slice(i, end + 1);
      if (EMOJI.test(lit)) {
        // `{ label: …, glyph: "✓" }` — the key is the name, and only that key.
        // Falling back to the window below would let the `glyph:` on the entry
        // above vouch for a field called `suffix:`, which is how a renamed
        // field once rendered `undefined` with every test still green.
        const key = /([\w$]+)\s*:\s*$/.exec(s.slice(Math.max(0, i - 60), i));
        // Otherwise: six lines is the reach from `return "🥉"` back up to the
        // `getRankEmoji` that gives it its name.
        const named = key
          ? ICON_NAME.test(key[1])
          : ICON_NAME.test(s.slice(0, i).split("\n").slice(-6).join("\n"));
        sites.push({ where: at(i), kind: "data", text: lit.slice(0, 40), ok: inHidden() || named });
      }
      i = end;
      continue;
    }

    // A JSX expression in text position: `>{…}` or `}{…}`. Not an object in an
    // argument list, and not `style={{…}}` — those are inside a tag, already
    // stepped over above.
    if (c === "{" && stack.length > 0 && />|}/.test(prevNonSpace(i))) {
      const end = blockEnd(s, i);
      // `{[ {icon: "📋"}, … ].map(…)}` defines the icons here and renders them
      // one level in, at `{item.icon}`. This is the definition; walk into it.
      if (/^\{\s*[[{]/.test(s.slice(i, i + 40))) continue;
      // `{ const Icon = row.icon; return (<Icon …/>) }` — the landing page's
      // SVG components, bound and then rendered as a tag. Not a glyph.
      if (ICON_BINDING.test(s.slice(i, Math.min(end, i + 400)))) continue;
      // Stop at the first `<`: what's being rendered is the head of the
      // expression, and the markup after it gets walked on its own.
      const lt = s.indexOf("<", i);
      const head = s.slice(i, Math.min(end, lt < 0 ? end : lt, i + 240));
      if (ICON_NAME.test(head)) {
        // `{stat.icon && <span aria-hidden>{stat.icon}</span>}` holds its own
        // hiding inside the expression rather than above it.
        const ok = inHidden() || /\baria-hidden\b/.test(s.slice(i, end));
        sites.push({ where: at(i), kind: "render", text: squash(head), ok });
      }
      continue;
    }

    // `s[i]` is one UTF-16 unit, and every emoji above U+FFFF is two of them —
    // so testing the unit finds ▶ and ✍ and misses 🔥 and 🎉 entirely.
    const cp = String.fromCodePoint(s.codePointAt(i)!);
    if (EMOJI.test(cp)) {
      sites.push({ where: at(i), kind: "text", text: cp, ok: inHidden() });
      i += cp.length - 1;
    }
  }

  return { sites, depth: stack.length, underflow };
}

const squash = (t: string) => t.replace(/\s+/g, " ").slice(0, 110);

/** Everything the app renders from. The dictionaries are prose; see the header. */
function scanned(): { rel: string; result: ReturnType<typeof scan> }[] {
  return sources()
    .filter(([rel]) => !rel.startsWith("lib/i18n/dictionaries/"))
    .map(([rel, raw]) => ({ rel, result: scan(rel, raw) }));
}

const all = scanned();
const sites = all.flatMap((f) => f.result.sites);
const failures = (kind: Kind) =>
  sites.filter((s) => s.kind === kind && !s.ok).map((s) => `${s.where}  ${s.text}`);

test("the walker understands the markup it is reading", () => {
  // A scan that silently stops finding tags passes every test below it. Two
  // things say it is still working: the tag stack comes back to zero in every
  // file, and it is still finding roughly as many emoji as the app has.
  for (const { rel, result } of all) {
    assert.equal(result.depth, 0, `${rel}: ${result.depth} tags left open — the walker lost its place`);
    assert.equal(result.underflow, 0, `${rel}: closed more tags than it opened`);
  }
  // And the population it should have found, counted a second way. `> 80` used
  // to stand here, which was the app's emoji count at the time and stopped
  // being one the moment the emoji were replaced by components: the number a
  // canary is set to has to be derived from the tree, or the first honest
  // change to the tree turns it into a number somebody edits down.
  //
  // The elements in `GRAPHIC` are the graphics that cannot hide from a plain
  // text search, so they are what the walker is measured against — and the
  // pattern is built out of that same set rather than spelled again here, so
  // adding one to it cannot leave this counting the old list. Every one of
  // them is an `iconName` site by construction, so a walker that has stopped
  // seeing tags cannot match this count, and a working one cannot miss it.
  const LITERAL = new RegExp(`<(${[...GRAPHIC].join("|")})\\b`, "g");
  let literal = 0;
  for (const [rel, raw] of sources()) {
    if (rel.startsWith("lib/i18n/dictionaries/")) continue;
    literal += (withoutComments(raw).match(LITERAL) ?? []).length;
  }
  assert.ok(literal > 0, "no graphic elements anywhere — the source list is wrong");
  // An imported icon — `<GearSix aria-hidden/>` in the top nav — is an
  // `iconName` site too, and no global text search can count those: the names
  // it would need live in each file's imports. So the walker is measured on
  // the element population alone, which is the half the two countings share.
  const ELEMENT = new RegExp(`^<(${[...GRAPHIC].join("|")})\\b`);
  const elements = sites.filter((s) => s.kind === "iconName" && ELEMENT.test(s.text));
  assert.equal(
    elements.length,
    literal,
    "the walker and a plain text search disagree about how many graphics this app draws\n" +
      elements.map((s) => `${s.where} ${s.text}`).join("\n"),
  );
});

test("every emoji written into the markup is hidden from a screen reader", () => {
  // The bottom nav, the streak flame, the empty-state glyphs, the transport
  // controls on the podcast player: all picture-beside-a-word, all announced
  // by Unicode name until this rule.
  assert.deepEqual(failures("text"), []);
});

test("no emoji reaches a screen reader through an attribute", () => {
  // `aria-label="🔥 Streak"` is the shape this catches: an attribute whose
  // whole job is to be read out, with a picture in it.
  assert.deepEqual(failures("attr"), []);
});

test("emoji held as data live under a name that says so", () => {
  // `icon`, `emoji`, `glyph`. Not style — it is the only handle the rule below
  // has on data that is nowhere near the JSX that renders it.
  assert.deepEqual(failures("data"), []);
});

test("every place an icon is rendered from data is hidden too", () => {
  // `{item.icon}`, `{level.emoji}`, `{getRankEmoji(rank)}`, `{completionEmoji}`
  // — the far end of the ones above.
  assert.deepEqual(failures("render"), []);
});

test("the glyphs that carried meaning have words beside them", () => {
  // Hiding these three would have deleted information rather than noise, so
  // each got a translated `sr-only` equivalent instead. If someone hides the
  // glyph and drops the text, the tests above stay green and the meaning is
  // gone — which is what this one is here to stop.
  const has = (rel: string, key: string) => {
    const s = withoutComments(sources().find(([r]) => r === rel)![1]);
    assert.match(s, new RegExp(`sr-only[^]{0,220}${key.replace(".", "\\.")}`), `${rel} lost ${key}`);
  };
  // 🥇🥈🥉 replace the rank number outright for the top three.
  has("app/leaderboard/page.tsx", "leaderboard.rank");
  // 🔒 was the only difference between a locked achievement and an earned one.
  has("app/dashboard/page.tsx", "common.locked");
  has("app/profile/page.tsx", "common.locked");
  // ✕ and a red tint were the whole of "this quiz answer is the wrong one" in
  // the landing page's demo card. It borrows the quiz's own word rather than
  // spending a tenth translation of "Incorrect".
  has("app/landing-page.tsx", "quiz.answerWrong");
});

test("no picture reaches a screen reader unnamed", () => {
  // An `<svg>` with no name is announced as nothing at all, which is why this
  // one hid for so long: the emoji bug was loud — "house Home, fire" — and
  // this one is silent. Hidden or named, same rule, no code point required.
  assert.deepEqual(failures("iconName"), []);
});

test("a picture is a picture whichever way it is spelled", () => {
  // The rule above used to be a rule about imported components, so it read the
  // spelling and not the thing. `<Check size={16} />` failed it; a hand-drawn
  // `<svg>` doing the same job on the line above produced no site at all —
  // which is how components/ProgressRing.tsx reached a screen reader unnamed
  // on the dashboard and the signed-in home, with this file green, for as long
  // as the ring has existed.
  //
  // A fixture rather than the tree, because the tree is the thing under test:
  // once the ring is hidden the population is all-passing again, and an
  // all-passing population cannot tell "the rule holds" from "the rule looks
  // at nothing". Here both spellings are present and both are wrong, so a
  // detector that has narrowed back to components fails on the `<svg>`.
  const fixture = [
    'import { Check } from "@phosphor-icons/react";',
    "export const Fixture = () => (",
    "  <div>",
    "    <svg width={40} height={40}><circle cx={20} cy={20} r={18} /></svg>",
    "    <Check size={16} />",
    '    <img src="/logo.png" />',
    "  </div>",
    ");",
  ].join("\n");
  const drawn = scan("fixture.tsx", fixture).sites.filter((s) => s.kind === "iconName");
  assert.deepEqual(
    drawn.map((s) => `${s.where} ${s.ok ? "named" : "unnamed"}`),
    ["fixture.tsx:4 unnamed", "fixture.tsx:5 unnamed", "fixture.tsx:6 unnamed"],
    "a graphic spelled as an element is being waved through",
  );

  // And the other direction: the ways of naming one all still count, so the
  // rule can be satisfied rather than only failed.
  const named = [
    'import { Check } from "@phosphor-icons/react";',
    "export const Named = () => (",
    '  <div aria-hidden>',
    "    <svg width={40} height={40} />",
    "    <Check size={16} />",
    "  </div>",
    ");",
  ].join("\n");
  assert.deepEqual(
    scan("named.tsx", named).sites.filter((s) => s.kind === "iconName" && !s.ok),
    [],
    "an ancestor's aria-hidden still covers what is under it",
  );
});

test("the icon component is hidden or named, and never neither", () => {
  // The exemption in `SELF_NAMING` rests entirely on this. `components/Icon.tsx`
  // is allowed to be drawn with no annotation at its call sites because it
  // carries its own, and the two halves have to be one decision: a `label`
  // makes it `role="img"` with that label as the name, and no `label` makes it
  // `aria-hidden`. Two independent props would let a refactor delete one and
  // leave a picture that is neither hidden nor named — which is the state this
  // whole file exists to make unreachable — with every test still green,
  // because the exemption would have stopped anything from looking.
  const found = sources().find(([rel]) => rel === "components/Icon.tsx");
  assert.ok(found, "components/Icon.tsx is not in the scanned sources");
  const src = withoutComments(found[1]);
  const svg = /<svg\b[\s\S]*?>/.exec(src);
  assert.ok(svg, "components/Icon.tsx no longer renders an <svg>");
  const tag = svg[0];
  assert.match(
    tag,
    /aria-label=\{label\}/,
    "the label prop is not what names the icon",
  );
  assert.match(
    tag,
    /aria-hidden=\{label \? undefined : true\}/,
    "aria-hidden is no longer the other half of the same condition as aria-label",
  );
  assert.match(
    tag,
    /role=\{label \? "img" : undefined\}/,
    "a named picture with no role is announced as a graphic with no kind",
  );
});

test("a control whose whole content is an icon carries a name", () => {
  // The one thing `SELF_NAMING` cannot cover. `aria-hidden` is right for a
  // mark beside a word and wrong for a mark that *is* the control, and the
  // component has no way to know which it is in — so a button holding one
  // hidden icon and nothing else announces itself as "button" and stops.
  // WCAG 4.1.2, Level A.
  //
  // Deliberately narrow: only a control whose body, with whitespace and
  // comments gone, is exactly one self-closing icon. A control with anything
  // else in it may be getting its words from a variable this file cannot
  // follow, and a rule that guesses at those is a rule somebody turns off.
  const CONTROL = /<(button|a|Link)\b([^>]*)>([\s\S]*?)<\/\1>/g;
  const lone = (src: string) => {
    const out: string[] = [];
    for (const m of src.matchAll(CONTROL)) {
      const body = m[3].trim();
      if (!/^<Icon\b[^>]*\/>$/.test(body)) continue;
      // Three ways this control is already named, in the order they cost the
      // reader nothing: a `label` on the mark itself, a name on the control,
      // or hidden text inside it — which the body test above has already
      // ruled out, so it is here for the day that test is widened.
      if (/\blabel=/.test(body)) continue;
      if (/aria-label|aria-labelledby|\btitle=/.test(m[2])) continue;
      out.push(squash(m[0]));
    }
    return out;
  };

  // The population here is all-passing, and an all-passing population cannot
  // tell "no control is unnamed" from "the pattern matches nothing". Both
  // spellings, both directions.
  assert.deepEqual(
    lone('<button onClick={x}><Icon name="trash" size={16} /></button>'),
    ['<button onClick={x}><Icon name="trash" size={16} /></button>'],
    "a nameless icon-only button is being waved through",
  );
  assert.deepEqual(lone('<button aria-label={t("a11y.delete")}><Icon name="trash" /></button>'), []);
  assert.deepEqual(lone('<button><Icon name="trash" label={t("a11y.delete")} /></button>'), []);
  assert.deepEqual(lone('<button><Icon name="trash" /> {t("pack.delete")}</button>'), []);

  const bad: string[] = [];
  for (const [rel, raw] of sources()) {
    if (rel.startsWith("lib/i18n/dictionaries/")) continue;
    const src = withoutComments(raw);
    for (const found of lone(src)) bad.push(`${rel}  ${found}`);
  }
  assert.deepEqual(bad, [], bad.join("\n"));
});

test("a table cell whose content is an icon says the same thing in words", () => {
  // The comparison table's forty cells. `<Check>` alone in a `<td>` is the
  // whole value of that row for that product, and it rendered a cell whose
  // textContent was "" — so the table announced ten feature names and four
  // columns of silence, and a reader could not learn a single fact from the
  // block the page is built around.
  //
  // Scoped to cells on purpose. Elsewhere an icon sits beside a heading that
  // already says it, and hiding it is the whole fix; in a data cell there is
  // no heading, and hiding it leaves nothing.
  assert.deepEqual(failures("cellWords"), []);
});

test("the tutor's collapse toggle says what it does", () => {
  // It renders one triangle and nothing else. Without a name it is announced
  // as "button" — a control a screen reader user can find and press but not
  // identify. WCAG 4.1.2, Level A.
  const s = withoutComments(sources().find(([r]) => r === "app/ai-tutor-chrome.tsx")![1]);
  const i = s.indexOf("setCollapsed(!collapsed)");
  assert.ok(i > 0, "the toggle moved");
  const open = tag(s, s.lastIndexOf("<button", i));
  assert.match(open, /aria-label=\{collapsed \? t\("tutor\.expand"\) : t\("tutor\.collapse"\)\}/);
  // Collapsed or not is state, not a second label.
  assert.match(open, /aria-expanded=\{!collapsed\}/);
});

test("no verdict mark is baked into a translated string", () => {
  // These are the ones the dictionary exemption above must not cover. An emoji
  // in a sentence has nowhere to go — but every tick in here was a prefix or a
  // suffix on a short label ("✕ Clear", "✓ Pro", "review scheduled ✓"), and a
  // prefix has somewhere to go: out of the string and into a hidden span in the
  // markup, where it draws the same pixels and says nothing.
  //
  // Leaving one here is worse than the emoji case, because it multiplies: the
  // glyph has to be re-typed into all nine translations, and a translator who
  // drops it, doubles it, or moves it to the other side of a right-to-left
  // sentence changes what the screen looks like.
  const offenders: string[] = [];
  for (const [rel, raw] of sources()) {
    if (!rel.startsWith("lib/i18n/dictionaries/")) continue;
    for (const line of raw.split("\n")) {
      if (VERDICT.test(line)) offenders.push(`${rel}  ${line.trim().slice(0, 70)}`);
    }
  }
  assert.deepEqual(offenders, []);
});
