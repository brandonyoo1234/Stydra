/**
 * A reader who has asked for reduced motion never gets the scrubbed scroll
 * story on `/`. They get the three plain rows at every width.
 *
 * Until w27 this was a hook: `useReducedMotion()` left the story out of the
 * tree. Now it is four classes, so that the server's HTML is already right and
 * the story never gets a box for these readers, which is what keeps it from
 * fetching `motion` (components/ScrollStory.tsx). The classes are
 * `hidden lg:block lg:motion-reduce:hidden` on `#how-desktop` and
 * `lg:hidden lg:motion-reduce:block` on the rows. Each pair of rules sets
 * `display` on the same element with the same specificity, so the one written
 * later in the built stylesheet wins. The answer rests on two things, and no
 * type check, build or other test notices when either goes:
 * - a class being there, since deleting `lg:motion-reduce:hidden` brings the
 *   story back for every wide-screen reader who asked for less movement;
 * - the order Tailwind writes the rules in, since `motion-reduce:hidden`
 *   without the `lg:` is written before `lg:block` and loses to it.
 *
 * So this compiles the two elements' own class lists with the app's
 * stylesheet, through the Tailwind compiler and optimiser the production build
 * runs. It then settles the cascade for `display` at phone, tablet and desktop
 * widths, with and without the setting, the way the browser would.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { compile, optimize } from "@tailwindcss/node";
import { join } from "node:path";
import { src } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

type Env = { width: number; reduce: boolean };
type Decl = { value: string; important: boolean; layer: string | null; media: string[]; supports: boolean };

/** The `#how` section's two children: their opening tags and what is inside each. */
function howChildren(): { tag: string; body: string }[] {
  const page = withoutComments(src("app/landing-page.tsx"));
  const start = page.search(/<section\b[^>]*\bid="how"/);
  assert.ok(start >= 0, "app/landing-page.tsx has a <section id=\"how\">");
  const open = page.indexOf(">", start) + 1;
  const section = page.slice(open, page.indexOf("</section>", open));
  const kids: { tag: string; body: string }[] = [];
  let depth = 0;
  let from = 0;
  let tag = "";
  for (const m of section.matchAll(/<div\b[^>]*?(\/)?>|<\/div>/g)) {
    if (m[0] === "</div>") {
      depth--;
      if (depth === 0) kids.push({ tag, body: section.slice(from, m.index) });
    } else if (!m[1]) {
      if (depth === 0) {
        tag = m[0];
        from = m.index + m[0].length;
      }
      depth++;
    }
  }
  assert.equal(depth, 0, "the #how section's divs do not balance; the scan is lost");
  return kids;
}

function classesOf(tag: string): string[] {
  const m = tag.match(/\bclassName="([^"]*)"/);
  assert.ok(m, `${tag} keeps its classes in a plain string, so this file can read them`);
  assert.doesNotMatch(tag, /\bstyle=/, `${tag} has an inline style, which outranks every class`);
  return m[1].split(/\s+/).filter(Boolean);
}

/** A CSS identifier as written in a selector, back to the class name it spells. */
function unescape(ident: string): string {
  return ident.replace(/\\([0-9a-fA-F]{1,6}) ?|\\(.)/g, (_, hex, ch) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : ch));
}

/** Does one media query list hold for this reader? Throws on anything it cannot answer. */
function holds(query: string, env: Env): boolean {
  const px = (v: string) => {
    const m = v.trim().match(/^([\d.]+)(rem|em|px)$/);
    if (!m) throw new Error(`cannot read the length ${v}`);
    return parseFloat(m[1]) * (m[2] === "px" ? 1 : 16);
  };
  return query.split(",").some((one) =>
    one.split(/\s+and\s+/).every((raw) => {
      const c = raw.trim().replace(/^\(|\)$/g, "").replace(/\s+/g, "");
      if (c === "all" || c === "screen") return true;
      if (c === "print") return false;
      let m;
      if ((m = c.match(/^prefers-reduced-motion:(reduce|no-preference)$/))) return (m[1] === "reduce") === env.reduce;
      if ((m = c.match(/^min-width:(.+)$/))) return env.width >= px(m[1]);
      if ((m = c.match(/^max-width:(.+)$/))) return env.width <= px(m[1]);
      if ((m = c.match(/^width(>=|>|<=|<)(.+)$/))) {
        const v = px(m[2]);
        return m[1] === ">=" ? env.width >= v : m[1] === ">" ? env.width > v : m[1] === "<=" ? env.width <= v : env.width < v;
      }
      throw new Error(`cannot answer the media condition "${raw}"`);
    }),
  );
}

/** Where the character after `from` that closes the current block sits, stepping over strings and inner blocks. */
function closeOf(css: string, from: number): number {
  let depth = 1;
  for (let i = from; i < css.length; i++) {
    const c = css[i];
    if (c === "\\") i++;
    else if (c === '"' || c === "'") {
      for (i++; i < css.length && css[i] !== c; i++) if (css[i] === "\\") i++;
    } else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  throw new Error("a block in the compiled stylesheet never closes");
}

/**
 * Every `display` declaration in `css` whose selector is exactly one of these
 * classes, in the order written, with the at-rules around it.
 */
function displayRules(sheet: string, classes: Set<string>): Decl[] {
  const css = withoutCssComments(sheet);
  // The class names a selector mentions, each read whole.
  const names = (text: string) => [...text.matchAll(/\.((?:\\.|[\w-])+)/g)].map((m) => unescape(m[1])).filter((c) => classes.has(c));
  const out: Decl[] = [];
  const walk = (from: number, to: number, layer: string | null, media: string[], supports: boolean) => {
    let i = from;
    while (i < to) {
      let j = i;
      while (j < to && css[j] !== "{" && css[j] !== ";") {
        if (css[j] === "\\") j++;
        else if (css[j] === '"' || css[j] === "'") {
          const q = css[j];
          for (j++; j < to && css[j] !== q; j++) if (css[j] === "\\") j++;
        }
        j++;
      }
      const prelude = css.slice(i, j).trim();
      if (j >= to) {
        assert.equal(prelude, "", `the compiled stylesheet ends in the middle of "${prelude.slice(0, 60)}"`);
        return;
      }
      if (css[j] === ";") {
        i = j + 1;
        continue;
      }
      const end = closeOf(css, j + 1);
      const body = css.slice(j + 1, end);
      i = end + 1;
      const at = prelude.match(/^@([\w-]+)\s*([^]*)$/);
      if (at?.[1] === "media") walk(j + 1, end, layer, [...media, at[2]], supports);
      else if (at?.[1] === "layer") walk(j + 1, end, at[2].trim() || "(anonymous)", media, supports);
      else if (at?.[1] === "supports") walk(j + 1, end, layer, media, true);
      else if (at) continue;
      else {
        if (!names(prelude).length || !/(?:^|[;{\s])display\s*:/.test(body)) continue;
        assert.doesNotMatch(body, /\{/, `"${prelude}" sets display through a nested rule, which this file does not follow`);
        for (const part of prelude.split(",")) {
          const m = part.trim().match(/^\.((?:\\.|[\w-])+)$/);
          if (!m || !classes.has(unescape(m[1]))) {
            if (names(part).length) throw new Error(`"${part.trim()}" sets display on ${names(part).join(", ")} in a way this file does not model`);
            continue;
          }
          for (const d of body.split(";").map((x) => x.trim()).filter((x) => /^display\s*:/.test(x))) {
            const v = d.replace(/^display\s*:\s*/, "");
            out.push({ value: v.replace(/\s*!important$/, ""), important: /!important$/.test(v), layer, media, supports });
          }
        }
      }
    }
  };
  walk(0, css.length, null, [], false);
  return out;
}

/** The `display` the browser gives an element with only these classes, for this reader. */
function displayFor(rules: Decl[], env: Env, what: string): string {
  const live = rules.filter((r) => r.media.every((q) => holds(q, env)));
  assert.ok(!live.some((r) => r.supports), `${what}: a display rule inside @supports is not modelled here`);
  assert.ok(new Set(live.map((r) => r.layer)).size <= 1, `${what}: display rules from more than one cascade layer are not modelled here`);
  const important = live.filter((r) => r.important);
  const winner = (important.length ? important : live).at(-1);
  return winner?.value ?? "block";
}

test("#how's story shows only on a wide screen for a reader who has not asked for less motion, and the rows everywhere else", async () => {
  const kids = howChildren();
  assert.equal(kids.length, 2, "#how holds the story and the rows, and nothing else at the top level");
  const story = kids.find((k) => /\bid="how-desktop"/.test(k.tag));
  const rows = kids.find((k) => k !== story);
  assert.ok(story && rows, "#how-desktop is one of #how's two children");
  assert.match(story.body, /<ScrollStory\b/, "#how-desktop is what holds the scroll story");
  assert.match(rows.body, /howSteps\.map\(/, "the other child is the plain rows");

  const storyClasses = classesOf(story.tag);
  const rowClasses = classesOf(rows.tag);
  const compiler = await compile(withoutCssComments(src("app/globals.css")), { base: join(ROOT, "app"), onDependency: () => {} });
  const css = optimize(compiler.build([...storyClasses, ...rowClasses]), { minify: true }).code;
  const storyRules = displayRules(css, new Set(storyClasses));
  const rowRules = displayRules(css, new Set(rowClasses));
  // This cannot pass on nothing: with no rules read, both elements come out as
  // display:block at every width, and a wide screen must answer differently
  // with the setting than without it.
  for (const width of [360, 390, 768, 1023, 1024, 1280, 1920]) {
    for (const reduce of [false, true]) {
      const env = { width, reduce };
      const wantStory = width >= 1024 && !reduce;
      const reader = `${width}px wide, ${reduce ? "reduced motion" : "no preference"}`;
      const s = displayFor(storyRules, env, "#how-desktop");
      const r = displayFor(rowRules, env, "the rows");
      assert.equal(s !== "none", wantStory, `at ${reader} the scroll story is display:${s}`);
      assert.equal(r !== "none", !wantStory, `at ${reader} the rows are display:${r}`);
    }
  }
});

test("the cascade reader here answers the one question that went wrong before", () => {
  // Anti-vacuity for the reader itself: an unprefixed `motion-reduce:hidden`
  // is written before `lg:block`, so for a wide reduced-motion reader the
  // later rule, `lg:block`, wins. Last-written-wins is the whole point.
  // The comment and the braces inside a string are there because the real
  // sheet opens with one and carries the other.
  const css =
    '/*! banner { */.tap:after{content:"}"}.hidden{display:none}' +
    ".hidden-until-ready{display:block}" +
    "@media (prefers-reduced-motion:reduce){.motion-reduce\\:hidden{display:none}}" +
    "@media (width>=64rem){.lg\\:block{display:block}}";
  const rules = displayRules(css, new Set(["hidden", "motion-reduce:hidden", "lg:block"]));
  assert.equal(displayFor(rules, { width: 1280, reduce: true }, "probe"), "block");
  assert.equal(displayFor(rules, { width: 390, reduce: true }, "probe"), "none");
  assert.throws(() => holds("(hover:hover)", { width: 1280, reduce: false }), /cannot answer/);
});
