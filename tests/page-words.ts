/**
 * The words a source file puts on a page, without the rest of the file.
 *
 * tests/legal-dates.test.ts keeps a fingerprint of what a document says beside
 * the date it claims to have last changed. A fingerprint of the whole file would
 * do that job badly: these pages carry more comment than prose, so every
 * explanation added above a paragraph, every class name and every padding value
 * would demand a new "Last updated" on a contract whose text had not moved — and
 * a date that is bumped for nothing is a date nobody believes, which is how
 * lib/public-pages.ts describes the sitemap going wrong the first time.
 *
 * So this reads the file as a syntax tree and keeps only what a reader could be
 * shown: JSX text, string literals and the fixed parts of template literals.
 *
 * Left out, on purpose:
 *  - comments, which the tree does not hold;
 *  - `import … from "…"` and `export … from "…"` specifiers;
 *  - anything under a `className` or `style` attribute, and the body of a
 *    `<style>` element — app/privacy/page.tsx carries a whole stylesheet as one
 *    template literal, with its own CSS comments inside;
 *  - HTML tags inside a string, with their attributes. The privacy policy is
 *    pasted HTML, and `style="font-size: 15px"` is not a sentence of it;
 *  - the expressions inside a template literal. That is what keeps the date
 *    itself out of the fingerprint (`Last updated ${longDate(…)}`), and what
 *    keeps it the same on every machine: the support address the policy prints
 *    comes from `NEXT_PUBLIC_SUPPORT_EMAIL`.
 *
 * Kept, although it is not prose: an `href`, an `id`, an `aria-label`. A link
 * that goes somewhere else is a change to what the page offers.
 *
 * Line endings and runs of whitespace are folded, so a checkout with CRLF
 * endings or a re-wrapped paragraph reads the same.
 */
import ts from "typescript";

const NOT_WORDS = new Set(["className", "style"]);

function fold(text: string): string {
  return text
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function wordsOf(source: string, fileName = "page.tsx"): string[] {
  const file = ts.createSourceFile(
    fileName,
    source.replace(/\r\n?/g, "\n"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const words: string[] = [];
  const keep = (text: string) => {
    const folded = fold(text);
    if (folded) words.push(folded);
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isJsxAttribute(node) && NOT_WORDS.has(node.name.getText(file))) return;
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(file) === "style") return;
    // `"use client"` at the top of a file is a string, and not one a reader sees.
    if (ts.isExpressionStatement(node) && ts.isStringLiteral(node.expression) && ts.isSourceFile(node.parent)) return;

    if (ts.isJsxText(node)) keep(node.text);
    else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) keep(node.text);
    else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) keep(node.text);

    ts.forEachChild(node, visit);
  };
  visit(file);
  return words;
}
