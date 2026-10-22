/**
 * Text that is wider than the box it is in, and what happens to it.
 *
 * Two failures, one shape. A word with nowhere to break — a URL, a chemical
 * name, a German compound noun, a file-derived pack title — is laid out at its
 * full width whatever box it is in, so the document grows wider than the phone
 * and every page can be swiped sideways past its own right edge. (Measured
 * before the fix: one 130-character URL dropped into a card took the document
 * from 375px to 487px, and /privacy shipped at 380px in a 375px window on its
 * own, from a three-column CCPA table.) And content that is legitimately wider
 * than the room — that table, the comparison table, the achievements strip, the
 * heatmap, a tutor transcript — has to be reachable by somebody who is not
 * holding a mouse, which a box with `overflow: auto` and no `tabindex` is not.
 *
 * Neither is checkable by type or by eye. The first is a default the app has to
 * opt out of once, globally, and the check is that it hasn't been opted back
 * in; the second is a rule about every scroll container that exists, including
 * the ones added after this file. So both are read out of the source.
 */
import { strict as assert } from "node:assert";
import { test } from "node:test";

import { bcp47, LOCALES, pageLanguage } from "../lib/i18n/config";
import { blockEnd, src, sources, tag } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

const CSS = withoutCssComments(src("app/globals.css"));

/** The top-level `selector { … }` rules of a stylesheet, braces balanced. */
function rules(css: string): { selector: string; body: string }[] {
  const out: { selector: string; body: string }[] = [];
  for (let i = 0; i < css.length; ) {
    const open = css.indexOf("{", i);
    if (open === -1) break;
    const end = blockEnd(css, open);
    out.push({ selector: css.slice(i, open).trim(), body: css.slice(open + 1, end - 1) });
    i = end;
  }
  return out;
}

/**
 * The values that actually break a word. `break-word` breaks one only when it
 * cannot fit on a line of its own, so nothing that fits today wraps
 * differently; `anywhere` is stricter and would also do. `normal` is the
 * default this rule exists to leave, and `break-all` is a `word-break` value
 * that means something else.
 */
const BREAKING = ["break-word", "anywhere"];

test("the app opts out of `overflow-wrap: normal` once, somewhere inherited", () => {
  const declaring = rules(CSS).filter((r) => /(^|[;\s])overflow-wrap\s*:/.test(r.body));
  assert.ok(
    declaring.length > 0,
    "No top-level rule in app/globals.css declares `overflow-wrap`. Without it a single " +
      "long token — a pasted URL, a model-written title — lays out at its full width and " +
      "takes the whole document sideways on a phone.",
  );

  // Inherited, so it covers the screens nobody thought of, including tomorrow's.
  const inheriting = declaring.filter((r) => /^(html|body|:root|\*)\b/.test(r.selector));
  assert.ok(
    inheriting.length > 0,
    `overflow-wrap is declared only on ${declaring.map((r) => r.selector).join(", ")}. ` +
      "The app has 51 `truncate`s on the places somebody thought of; the text this protects " +
      "is written by a model, by a translator and by the student, so the boxes it can appear " +
      "in are not a list anyone can finish. It has to be inherited from the document.",
  );

  for (const rule of inheriting) {
    const value = /overflow-wrap\s*:\s*([a-z-]+)/.exec(rule.body)?.[1];
    assert.ok(
      value && BREAKING.includes(value),
      `${rule.selector} sets \`overflow-wrap: ${value}\`, which does not break a long word. ` +
        `Expected one of ${BREAKING.join(", ")}.`,
    );
  }
});

/**
 * Korean, broken between its words rather than inside them.
 *
 * A browser breaks Korean between any two syllables by default, so a heading
 * on /ko ended one line on "준" and began the next on "비". The fix is one
 * declaration, and two things make it the wrong declaration without making it
 * disappear: a selector the Korean words do not carry, and a layer that
 * outranks the `break-all` a copied URL depends on.
 */
test("Korean breaks at its spaces, not between syllables", () => {
  const keepAll = rules(CSS)
    .filter((r) => /^@layer\s+base$/.test(r.selector))
    .flatMap((r) => rules(r.body))
    .filter((r) => r.selector === ":lang(ko)" && /(^|[;\s])word-break\s*:\s*keep-all\b/.test(r.body));
  assert.equal(
    keepAll.length,
    1,
    "app/globals.css has no `@layer base { :lang(ko) { word-break: keep-all } }`. Without it " +
      "Korean wraps between any two syllables and headings split mid-word; unlayered, it " +
      "would outrank every `break-all` utility in the app.",
  );

  // The selector has to be one the Korean words carry. The page wrapper takes
  // its `lang` from pageLanguage, which is "ko" on /ko whoever is reading; the
  // landing page's own wrapper takes bcp47, and `:lang(ko)` matches a tag only
  // when it is "ko" or starts "ko-".
  for (const reader of LOCALES) assert.equal(pageLanguage("/ko", reader), "ko", `/ko for a ${reader} reader`);
  assert.match(bcp47("ko"), /^ko(?:-|$)/);
});

test("nothing puts `overflow-wrap` back to normal", () => {
  // The three ways to undo it: the property, its legacy alias, and Tailwind's
  // `break-normal` utility, which is both of them at once.
  for (const [rel, raw] of [...sources(), ["app/globals.css", CSS] as [string, string]]) {
    const code = rel.endsWith(".css") ? raw : withoutComments(raw);
    for (const re of [/overflow-wrap\s*:\s*normal/, /word-wrap\s*:\s*normal/, /\bbreak-normal\b/]) {
      const m = re.exec(code);
      assert.equal(
        m,
        null,
        `${rel} contains \`${m?.[0]}\`, which switches long-word breaking back off for its ` +
          "subtree. The global rule in app/globals.css is what keeps a pasted URL from " +
          "taking the document wider than the phone.",
      );
    }
  }
});

/**
 * A box that scrolls and holds nothing focusable is a box a keyboard cannot
 * scroll. Four of the six in the tree are exactly that — achievement tiles,
 * heatmap cells, chat bubbles, table cells, every one of them a plain `<div>` —
 * so tabbing walks straight past the box to the next control and everything
 * past its edge is unreachable without a pointer (WCAG 2.1.1). `no-scrollbar`,
 * which five of them carry, takes away even the bar that would say there is
 * more to see.
 */
const SCROLLS = /overflow-(?:x-|y-)?auto|overflow(?:X|Y)?\s*:\s*"?auto/;

/**
 * The scroll containers that do not need a `tabIndex` of their own, and why.
 *
 * Each reason is the rule rather than an exception to it: a container whose
 * own children are focusable is already keyboard-scrollable,
 * because moving focus to a child scrolls it into view. Matched on a substring
 * of the opening tag, and every entry has to match something — a stale
 * exemption is how a list like this stops describing the app.
 */
const KEYBOARD_EXEMPT: { file: string; marks: string; why: string }[] = [
  {
    file: "app/pack/[id]/page.tsx",
    marks: "flex flex-1 flex-col items-center justify-center-safe px-4 sm:px-6 py-8 overflow-y-auto",
    why:
      "The recall screen's body. What scrolls here is the screen itself, and it holds the " +
      "answer box and the rating buttons — tabbing through those is what scrolls it.",
  },
  {
    file: "app/pack/[id]/page.tsx",
    marks:
      "flex flex-1 flex-col items-center justify-center-safe px-4 sm:px-6 gap-5 sm:gap-6 " +
      "overflow-y-auto",
    why:
      "The study screen's body — the same box as the recall one above, holding the flashcard " +
      "and the Hard/Medium/Easy row, and on the way out a summary with Study again, Done and " +
      "the offer's checkout link. Tabbing to any of those is what scrolls it.",
  },
  {
    file: "app/voice-tutor/page.tsx",
    marks: 'aria-label={t("voiceTutor.packPickerAria")}',
    why:
      "The pack picker's list, capped at 280px. Every option in it is a <button>, and " +
      "useDropdownKeys walks them with the arrow keys — moving focus to an option is what " +
      "scrolls it into view.",
  },
];

test("every scroll container can be scrolled from a keyboard", () => {
  const used = new Set<string>();
  const offenders: string[] = [];

  for (const [rel, raw] of sources()) {
    if (!rel.endsWith(".tsx")) continue;
    const code = withoutComments(raw);
    const seen = new Set<string>();

    for (let i = 0; i < code.length; i++) {
      if (code[i] !== "<" || !/[A-Za-z]/.test(code[i + 1] ?? "")) continue;
      const opening = tag(code, i);
      i += opening.length - 1;
      if (!SCROLLS.test(opening) || seen.has(opening)) continue;
      seen.add(opening);

      if (/\btabIndex=\{0\}/.test(opening)) continue;
      const exempt = KEYBOARD_EXEMPT.find((e) => e.file === rel && opening.includes(e.marks));
      if (exempt) { used.add(exempt.marks); continue; }
      offenders.push(`${rel}: ${opening.replace(/\s+/g, " ").slice(0, 120)}`);
    }
  }

  assert.deepEqual(
    offenders,
    [],
    "These boxes scroll but cannot be scrolled without a pointer. Give the element " +
      "`tabIndex={0}` (and a name, if landing on it would otherwise announce nothing), or " +
      "add it to KEYBOARD_EXEMPT with the focusable children that make it reachable:\n" +
      offenders.join("\n"),
  );

  for (const e of KEYBOARD_EXEMPT) {
    assert.ok(
      used.has(e.marks),
      `KEYBOARD_EXEMPT names a container in ${e.file} that no longer exists: "${e.marks}". ` +
        "Delete the entry, or fix the marks it matches on.",
    );
  }
});

/**
 * `justify-center` on a box that scrolls, which is a scrollbar that cannot
 * reach the beginning.
 *
 * Centring distributes the overflow to both ends, and `scrollTop` cannot go
 * negative, so whatever is pushed above the top edge is unreachable by any
 * gesture — the box grows a scrollbar and still hides the first thing in it.
 * Measured in Chromium: a session summary 77px too tall for a 543px overlay
 * put 39px of its own heading out of reach, and only the other 39px scrolled.
 *
 * `justify-center-safe` is `justify-content: safe center` — centred while the
 * content fits, aligned to the start the moment it doesn't. A browser too old
 * for the keyword drops the declaration and top-aligns, which is the same
 * answer. There is no case where the unsafe one is what a scrolling box wants.
 */
test("a scrolling box that centres its content centres it safely", () => {
  const offenders: string[] = [];

  for (const [rel, raw] of sources()) {
    if (!rel.endsWith(".tsx")) continue;
    const code = withoutComments(raw);
    const seen = new Set<string>();

    for (let i = 0; i < code.length; i++) {
      if (code[i] !== "<" || !/[A-Za-z]/.test(code[i + 1] ?? "")) continue;
      const opening = tag(code, i);
      i += opening.length - 1;
      if (!SCROLLS.test(opening) || seen.has(opening)) continue;
      seen.add(opening);

      // The cross axis is centred by `items-center` and overflows sideways,
      // which is a different box with a different fix; this is the main axis.
      if (/justify-center(?!-safe)/.test(opening)) {
        offenders.push(`${rel}: ${opening.replace(/\s+/g, " ").slice(0, 120)}`);
      }
    }
  }

  assert.deepEqual(
    offenders,
    [],
    "These boxes scroll and centre unsafely, so the top of what they hold cannot be " +
      "scrolled to. Use `justify-center-safe`:\n" + offenders.join("\n"),
  );
});

test("every table scrolls inside its own box, and says what it is", () => {
  let found = 0;

  // Screens only. The one other `<table>` in the tree builds the reminder
  // email in lib/reminders.ts, where a table *is* the layout primitive, the
  // client is Gmail rather than a browser tab, and there is no viewport for it
  // to overflow — every rule below would be the wrong rule there.
  for (const [rel, raw] of sources()) {
    if (!rel.endsWith(".tsx")) continue;
    const code = withoutComments(raw);
    for (let i = code.indexOf("<table"); i !== -1; i = code.indexOf("<table", i + 1)) {
      found++;

      // A table cannot be squeezed below its min-content width — `width: 100%`
      // does nothing about it — so the box around it is the only thing that
      // keeps a wide one off the rest of the page. The CCPA table on /privacy
      // is 324px of legal prose in a 261px card on a 375px phone.
      const before = code.slice(Math.max(0, i - 400), i);
      assert.ok(
        /overflow-x-auto|table-scroll/.test(before),
        `The table at ${rel}:${code.slice(0, i).split("\n").length} is not inside a ` +
          "horizontal scroller. Wrap it the way app/privacy/page.tsx does, so a table wider " +
          "than the phone scrolls in its own box instead of widening the document.",
      );

      const close = code.indexOf("</table>", i);
      const body = code.slice(i, close === -1 ? code.length : close);
      const caption = body.indexOf("<caption");
      assert.notEqual(
        caption,
        -1,
        `The table at ${rel} has no <caption>. Without one a screen reader announces ` +
          '"table, 5 columns, 11 rows" and nothing about what is in it — the heading above ' +
          "it belongs to the section, not to the table.",
      );
      const firstRow = body.search(/<(thead|tbody|tr)\b/);
      assert.ok(
        firstRow === -1 || caption < firstRow,
        `The <caption> at ${rel} comes after the first row. It has to be the table's first ` +
          "child to be its name.",
      );

      for (const th of body.matchAll(/<th\b[^>]*>/g)) {
        assert.ok(
          /\bscope=/.test(th[0]),
          `A <th> at ${rel} has no \`scope\`: ${th[0].replace(/\s+/g, " ").slice(0, 100)}. ` +
            "`scope` is what makes a cell announce its row and its column rather than a bare " +
            '"Yes" — in a comparison table the two headers are the whole of what a cell means.',
        );
      }
    }
  }

  // One since w69 took the comparison table off the landing: /privacy's.
  assert.ok(found >= 1, `Expected to find the app's tables; found ${found}.`);
});

test("the pasted privacy policy's table is wrapped and styled to scroll", () => {
  const page = src("app/privacy/page.tsx");

  assert.ok(
    /\.privacy-content\s+\.table-scroll\s*\{[^}]*overflow-x\s*:\s*auto/.test(page),
    "The .table-scroll rule on /privacy no longer sets `overflow-x: auto`. The div is still " +
      "in the markup, so the table would go back to widening the page with nothing to say so.",
  );
  assert.ok(
    /\.privacy-content\s+table\s*\{[^}]*margin\s*:\s*0/.test(page),
    "The table inside .table-scroll should carry no margin of its own — the wrapper owns the " +
      "spacing now, and two of them stack.",
  );
});
