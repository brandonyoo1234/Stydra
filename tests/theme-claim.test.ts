/**
 * What the theme control is allowed to say, and when it is allowed to say it.
 *
 * A saved theme lives in localStorage, so a server has never seen one. Every
 * render the server does is DEFAULT_THEME, and that HTML is what a phone looks
 * at for the whole of hydration. The *page* is fine over that window — the
 * head script in lib/theme-boot puts the saved theme on `data-theme` before
 * the first paint, which is the entire reason it exists — so a student who
 * chose Ocean opens a blue app. What was not fine was the pill in the nav next
 * to it: drawn straight from the provider's `theme`, it was a forest-green dot
 * with a leaf on it, named "Switch theme: Forest", sitting on that blue page
 * from the first frame until the bundle finished running. The page and the
 * control that tells you what the page is set to disagreed, on every load, for
 * everyone who had ever changed their theme.
 *
 * Two rules come out of that, and this file holds both:
 *
 *  - The provider raises a flag when it has *read* the theme, and the control
 *    names, marks and ticks nothing until then. Colour is exempt and only
 *    colour: it comes from CSS, off the attribute the script already settled.
 *  - The script and the provider read the same key to the same theme. They are
 *    two readers a few hundred milliseconds apart, and where they disagree the
 *    page is painted by one and labelled by the other. `THEMES[saved]` was the
 *    provider's half and it answers for "constructor" — see below.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { THEMES, type ThemeName } from "../lib/themes";
import {
  DEFAULT_THEME,
  THEME_ATTR,
  preHydrationThemeScript,
  storedTheme,
} from "../lib/theme-boot";
import { src, block, skipString } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

const PROVIDER = "app/theme-provider.tsx";
const PICKER = "components/ThemePicker.tsx";

// ── The two readers of the same key ────────────────────────────────────────

/**
 * The theme the head script paints, for a given stored value.
 *
 * The real script against a stub browser, the same shape
 * tests/theme-boot.test.ts runs it in — it is ES5 source with no imports, so
 * its globals go in as parameters. Only the attribute is kept here; the tags
 * are that file's subject.
 */
function themePainted(stored: string | null): string {
  const attrs: Record<string, string> = {};
  const document = {
    documentElement: {
      setAttribute(k: string, v: string) {
        attrs[k] = v;
      },
    },
    createElement: (tag: string) => ({ tag }),
    head: { appendChild() {} },
  };
  const localStorage = { getItem: () => stored };
  new Function("document", "localStorage", preHydrationThemeScript())(document, localStorage);
  return attrs[THEME_ATTR];
}

/**
 * Everything that could be sitting under this key.
 *
 * Every theme, nothing, and junk of the four kinds that have caught something:
 * a name that is a prefix of a real one, a name in the wrong case, a name that
 * was never a theme, and the properties every object literal answers for.
 */
const STORED_VALUES: (string | null)[] = [
  null, "", "  ",
  ...Object.keys(THEMES),
  "o", "f", "oce", "Ocean", "OCEAN", "purple", "forest ",
  "constructor", "__proto__", "toString", "valueOf", "hasOwnProperty",
];

test("the provider reads a stored value to the theme the page is already painted", () => {
  // The one assertion that ties the two halves together. `null` from
  // storedTheme is "nobody chose", and the script's own answer to that is the
  // fallback — so the comparison is made with the fallback filled in, rather
  // than by asserting the fallback twice.
  for (const raw of STORED_VALUES) {
    assert.equal(
      storedTheme(raw) ?? DEFAULT_THEME,
      themePainted(raw),
      `stored ${JSON.stringify(raw)}: the page and the picker disagree`,
    );
  }
  // The loop is only worth anything if it ran over every theme, so that is
  // asserted rather than left to what the list above happens to hold.
  for (const name of Object.keys(THEMES)) assert.ok(STORED_VALUES.includes(name), name);
});

test("every theme the app has comes back as itself", () => {
  const seen: string[] = [];
  for (const name of Object.keys(THEMES) as ThemeName[]) {
    assert.equal(storedTheme(name), name);
    seen.push(name);
  }
  assert.deepEqual(seen, Object.keys(THEMES));
});

test("a value that names no theme is nobody's choice, not the default", () => {
  // `null` rather than DEFAULT_THEME, and the difference is the whole reason
  // the provider can leave the script's work alone: "forest" would be a theme
  // to go and apply over whatever the script painted, and null is the fact
  // that nothing was chosen, which is what makes it safe to do nothing.
  for (const raw of STORED_VALUES) {
    if (Object.keys(THEMES).includes(raw as string)) continue;
    assert.equal(storedTheme(raw), null, JSON.stringify(raw));
  }
});

test("the lookup the provider used to do accepts five strings that name no theme", () => {
  // Not hypothetical and not about attackers. `if (saved && THEMES[saved])`
  // was the gate, and every one of these is truthy on any object literal, so
  // the provider would adopt the string and put it on <html> as a theme —
  // over a fallback the script had already got right, leaving a picker whose
  // current theme has no name, no emoji and no colour.
  const table = THEMES as unknown as Record<string, unknown>;
  const inherited = ["constructor", "__proto__", "toString", "valueOf", "hasOwnProperty"];
  assert.deepEqual(inherited.filter((k) => table[k]), inherited);
  for (const k of inherited) assert.equal(storedTheme(k), null, k);
});

// ── The flag, and where the provider raises it ─────────────────────────────

/**
 * The statements a `{…}` block is made of, at its own level and no deeper.
 *
 * Brace depth alone is not the question being asked. `if (x) setReady(true);`
 * is nested in nothing and is still a conditional raise, so what has to be
 * established is that the raise is a statement of the effect *itself* — which
 * means cutting at a `;` or a closing `}` that lands back at depth zero, and
 * at nothing else. A `)` returning to depth zero is the end of a condition,
 * not the end of a statement, and cutting there is exactly how a brace-less
 * `if` would read as an unconditional call.
 */
function statements(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 1;
  for (let i = 1; i < body.length - 1; i++) {
    const c = body[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(body, i); continue; }
    if (c === "{" || c === "(" || c === "[") { depth++; continue; }
    if (c === "}" || c === ")" || c === "]") {
      if (--depth === 0 && c === "}") { out.push(body.slice(start, i + 1)); start = i + 1; }
      continue;
    }
    if (c === ";" && depth === 0) { out.push(body.slice(start, i)); start = i + 1; }
  }
  out.push(body.slice(start, body.length - 1));
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * Whether the provider's mount effect raises the flag for every reader.
 *
 * `setReady(true)` has to be a statement of the effect's own body. `ready` says
 * React has finished reading what the head script read, and by the end of that
 * effect it has — whether storage named a theme, named junk, or threw, because
 * the script fell back to DEFAULT_THEME for the last two and DEFAULT_THEME is
 * what `theme` already holds. Put the raise under any condition and the
 * readers it stops firing for are precisely the readers with nothing saved,
 * whose control would then go on saying nothing for the rest of the session.
 */
function raisesReady(source: string): boolean {
  const code = withoutComments(source);
  const effect = code.indexOf("useEffect(");
  if (effect < 0) return false;
  const open = code.indexOf("{", code.indexOf("=>", effect));
  return statements(block(code, open)).includes("setReady(true)");
}

test("the rule tells the effect's own body from anything conditional inside it", () => {
  const wrap = (inner: string) => `useEffect(() => {\n${inner}\n}, []);`;
  assert.equal(raisesReady(wrap("  setReady(true);")), true);
  // Every shape of "only when we found something", including the two that are
  // nested in no braces at all and so read as unconditional to a depth count.
  for (const inner of [
    "  if (saved) {\n    setReady(true);\n  }",
    "  try {\n    if (saved) { setReady(true); }\n  } catch {}",
    "  if (saved) setReady(true);",
    "  saved && setReady(true);",
    "  if (saved)\n    setReady(true);",
  ]) {
    assert.equal(raisesReady(wrap(inner)), false, inner);
  }
  // Not raised at all, raised to the wrong value, and raised only in a comment
  // — none of which is a flag a control can start speaking on.
  assert.equal(raisesReady(wrap("  applyFavicon(saved);")), false);
  assert.equal(raisesReady(wrap("  setReady(false);")), false);
  assert.equal(raisesReady(wrap("  // setReady(true);")), false);
  // A brace inside a string is not a block, which a scan that did not step
  // over quotes would get wrong in the direction that passes.
  assert.equal(raisesReady(wrap('  const k = "{{{";\n  setReady(true);')), true);
  // A real effect: a raise after a try/catch is still the effect's own.
  assert.equal(
    raisesReady(wrap("  try {\n    const s = read();\n    if (s) { apply(s); }\n  } catch {}\n  setReady(true);")),
    true,
  );
});

test("the provider raises ready for every reader, not only the ones with a theme saved", () => {
  assert.equal(raisesReady(src(PROVIDER)), true);
});

test("the flag the control waits on is the flag the provider raises", () => {
  const code = withoutComments(src(PROVIDER));
  assert.match(code, /const \[ready, setReady\] = useState\(false\)/);
  // Handed to consumers as the state, not as a constant. `ready: true` in the
  // context value is the defect with a flag bolted on: every control unblocks
  // on the first render, which is the render that knows nothing.
  assert.match(code, /ThemeContext\.Provider value=\{\{[^}]*\bready\b[^}]*\}\}/);
  assert.doesNotMatch(code, /\bready:\s*true\b/);
  assert.match(withoutComments(src(PICKER)), /const \{[^}]*\bready\b[^}]*\} = useTheme\(\)/);
});

test("the provider reads storage through the same matcher the script uses", () => {
  const code = withoutComments(src(PROVIDER));
  assert.match(code, /storedTheme\(\s*localStorage\.getItem\(THEME_STORAGE_KEY\)\s*\)/);
  // The lookup that answered for "constructor" must not come back beside it.
  assert.doesNotMatch(code, /THEMES\[\s*saved\s*\]/);
});

// ── What the control may put on the screen ─────────────────────────────────

/**
 * Whether a gate's definition is one, given its right-hand side as source.
 *
 * Run, not matched. The rule is a behaviour — before the flag it yields
 * *nothing*, and after it yields exactly the theme the provider holds and no
 * substitute for it — and every wrong gate that has been written by hand is
 * wrong in one of those two ways while reading, at a glance, like a gate:
 * `ready ? theme : DEFAULT_THEME` fails the first, `ready ? DEFAULT_THEME :
 * null` fails the second, and `ready && theme` yields `false`, which is a
 * value, and is what makes `{shown && …}` look like it works.
 */
function gateHolds(rhs: string): boolean {
  let fn: (...args: unknown[]) => unknown;
  try {
    fn = new Function("ready", "theme", "DEFAULT_THEME", "THEMES", `return (${rhs});`) as typeof fn;
  } catch {
    return false;
  }
  for (const name of Object.keys(THEMES)) {
    if (fn(false, name, DEFAULT_THEME, THEMES) !== null) return false;
    if (fn(true, name, DEFAULT_THEME, THEMES) !== name) return false;
  }
  return true;
}

/**
 * Every place a component puts a theme into its markup without being told one.
 *
 * There are four doors, because four things in this codebase are a theme: the
 * provider's `theme`, DEFAULT_THEME, a name written out as a string, and a row
 * of THEMES. Three of them are the server's guess until the mount effect has
 * run, and the fourth is only as good as whatever indexes it. So the rule is
 * not "don't mention a theme" — it is that every door leads through the one
 * gated value, named by the caller, whose definition is run by `gateHolds`: a
 * gate falling back to a theme instead of to nothing is not a gate, it is the
 * guess with a longer spelling.
 *
 * Import declarations come out first. A module specifier is a path, not a
 * theme — `@/app/theme-provider` contains the word — and no import can put
 * anything on a screen: whatever it binds has to be *used* on some other line,
 * which is a line this scan does read, and an import that is never used fails
 * eslint before it gets here.
 *
 * Line by line rather than by regex across the file, so the report names the
 * line that is wrong; and over comment-free source, because this component's
 * own comments quote the shape they replaced.
 */
function themeClaims(source: string, gate: string): string[] {
  const names = Object.keys(THEMES);
  const lines = withoutComments(source)
    .replace(/^[ \t]*import\s*["'][^"']*["'];?/gm, "")
    .replace(/^[ \t]*import\b[\s\S]*?from\s*["'][^"']*["'];?/gm, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const out: string[] = [];
  if (!lines.some((l) => l.startsWith(`const ${gate} =`))) out.push(`gate: no ${gate}`);
  for (const line of lines) {
    // Where the value arrives from the provider. Naming it is not claiming it.
    if (/^const \{[^}]*\} = useTheme\(\)/.test(line)) continue;
    if (line.startsWith(`const ${gate} =`)) {
      const rhs = line.slice(line.indexOf("=") + 1).replace(/;\s*$/, "").trim();
      if (!gateHolds(rhs)) out.push(`gate: ${line}`);
      continue;
    }
    if (/\btheme\b/.test(line)) out.push(`theme: ${line}`);
    if (/\bDEFAULT_THEME\b/.test(line)) out.push(`DEFAULT_THEME: ${line}`);
    if (names.some((n) => line.includes(`"${n}"`))) out.push(`literal: ${line}`);
    for (const m of line.matchAll(/THEMES\[([^\]]+)\]/g)) {
      // `key` is the option being drawn, which is a theme this control is
      // listing rather than the one it says is on. Listing Ocean is true
      // whatever the page is set to; ticking it is the claim, and that is
      // `active`, which comes from the gate.
      if (m[1] !== gate && m[1] !== "key") out.push(`THEMES[${m[1]}]: ${line}`);
    }
    for (const m of line.matchAll(/THEMES\.(\w+)/g)) {
      if (names.includes(m[1])) out.push(`THEMES.${m[1]}: ${line}`);
    }
  }
  return out;
}

// Verbatim from ThemePicker as it stood, so the rule is checked against the
// thing it was written to find rather than against a paraphrase of it.
const PICKER_BEFORE = `
  const { theme, setTheme } = useTheme();
  const current = THEMES[theme];
        aria-label={\`\${t("themes.switchAria")}: \${t(\`themes.\${theme}\`)}\`}
          style={{ background: current.primary }}
        <span className="sm:hidden" aria-hidden>{current.emoji}</span>
              const active = theme === key;
`;

test("the rule finds every claim the control used to make before it was told", () => {
  const found = themeClaims(PICKER_BEFORE, "shown");
  // No gate at all is the first thing wrong with it.
  assert.ok(found.includes("gate: no shown"), found.join("\n"));
  const guilty = found.filter((f) => !f.startsWith("gate")).map((f) => f.slice(f.indexOf(": ") + 2));
  // The three lines that drew a theme without being told one: the row of
  // tokens the dot and the emoji were read out of, the label that named it,
  // and the tick. And only those three — `current.primary` and
  // `current.emoji` mention no theme and are reported through the line that
  // defined `current`, not on their own, or the rule would be "this file
  // changed" wearing a docblock.
  assert.deepEqual([...new Set(guilty)].sort(), [
    "aria-label={`${t(\"themes.switchAria\")}: ${t(`themes.${theme}`)}`}",
    "const active = theme === key;",
    "const current = THEMES[theme];",
  ]);
  // That middle line is two claims, not one: a theme indexed and a theme named.
  assert.deepEqual(found.filter((f) => f.startsWith("THEMES[theme]")).length, 1);
  assert.equal(found.filter((f) => f.startsWith("theme:")).length, 3);
});

test("the rule is not satisfied by a gate that falls back to a guess", () => {
  const gated = (def: string) => themeClaims(`const shown = ${def};`, "shown");
  assert.deepEqual(gated("ready ? theme : null"), []);
  // Each of these is a control that speaks before it is told, or one that
  // speaks about the wrong thing after it is — in a shape that reads at a
  // glance like one that waits.
  for (const def of ["theme", "ready ? theme : theme", "ready ? theme : DEFAULT_THEME",
    'ready ? theme : "forest"', "ready && theme", "theme ?? null",
    "ready ? DEFAULT_THEME : null", "ready ? theme : undefined", "null"]) {
    assert.deepEqual(gated(def), [`gate: const shown = ${def};`], def);
  }
});

test("the rule reads code, not comments, and not the paths of imports", () => {
  // tests/strip-comments.test.ts holds the first of those for the suite; it
  // matters here in particular, because ThemePicker's comments quote `theme`
  // and DEFAULT_THEME while explaining why neither may be drawn.
  assert.deepEqual(
    themeClaims(`const shown = ready ? theme : null;\n// THEMES[theme] and DEFAULT_THEME`, "shown"),
    [],
  );
  assert.deepEqual(
    themeClaims(`const shown = ready ? theme : null;\n/* const active = theme === key; */`, "shown"),
    [],
  );
  // A module whose path spells a theme is not a theme, on one line or five.
  assert.deepEqual(
    themeClaims(
      `import { useTheme } from "@/app/theme-provider";\nimport {\n  THEMES,\n  DEFAULT_THEME,\n} from "@/lib/themes";\nconst shown = ready ? theme : null;`,
      "shown",
    ),
    [],
  );
  // But the moment one of those names is used, the use is the claim.
  assert.deepEqual(
    themeClaims(
      `import { THEMES } from "@/lib/themes";\nconst shown = ready ? theme : null;\nconst c = THEMES[DEFAULT_THEME];`,
      "shown",
    ),
    [
      "DEFAULT_THEME: const c = THEMES[DEFAULT_THEME];",
      "THEMES[DEFAULT_THEME]: const c = THEMES[DEFAULT_THEME];",
    ],
  );
});

test("the control names, marks and ticks nothing until it has been told a theme", () => {
  assert.deepEqual(themeClaims(src(PICKER), "shown"), []);
});

test("the control's colour comes from CSS, so it never has to wait", () => {
  // The dot is the only part of the pill that is right on the first frame, and
  // it is right because --primary hangs off the same data-theme the script
  // set. Reading it from THEMES instead is what made a blue page wear a green
  // dot — and would leave the pill blank for a second if it were merely gated.
  const code = withoutComments(src(PICKER));
  assert.match(code, /background: "var\(--primary\)"/);
  // The stylesheet has to be the other half of that, or the dot is a colour
  // nothing defines. tests/theme-contrast.test.ts holds the values themselves.
  assert.match(withoutCssComments(src("app/globals.css")), /\[data-theme="ocean"\][\s\S]{0,400}?--primary:/);
});
