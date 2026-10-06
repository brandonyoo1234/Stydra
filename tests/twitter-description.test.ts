/**
 * The site-wide share card says one thing under its title, whoever reads it.
 *
 * app/layout.tsx carries the fallback `openGraph` and `twitter` blocks, which
 * reach every page that writes neither: /auth, /upgrade, /upload, /claim,
 * /reset-password, the dashboard and the rest of the signed-in app. Next
 * inherits the two blocks separately, and X reads `twitter:description` before
 * it looks at `og:description`, so they are two sentences a link can go out
 * with, not one.
 *
 * They were two string literals. The Open Graph one was rewritten to name what
 * the product does; the Twitter one kept the older line and its em dash, and
 * the build carried both on 22 prerendered pages: one description for
 * Facebook, iMessage and Slack, another for X, on the same link.
 *
 * What is held here, on the layout's source as the compiler parses it:
 *   - both blocks take their description from the same named constant, so
 *     rewriting one rewrites the other;
 *   - that constant is one plain string, declared once;
 *   - the retired sentence is not in the file's code.
 *
 * The layout is read, not imported: it loads `next/font` and the stylesheet,
 * neither of which exists outside a Next build. tests/share-head.test.ts holds
 * the same agreement for `/` and the nine translated landings, which write
 * their own blocks through `shareMeta`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const FILE = "app/layout.tsx";
const SOURCE = src(FILE);
const TREE = ts.createSourceFile(FILE, SOURCE, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

/** Every top-level `const name = …` in the file, by name. A name declared twice is kept twice. */
function topLevelConsts(): Map<string, ts.Expression[]> {
  const found = new Map<string, ts.Expression[]>();
  for (const statement of TREE.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const d of statement.declarationList.declarations) {
      if (!ts.isIdentifier(d.name) || !d.initializer) continue;
      found.set(d.name.text, [...(found.get(d.name.text) ?? []), d.initializer]);
    }
  }
  return found;
}

function property(object: ts.ObjectLiteralExpression, name: string, where: string): ts.Expression {
  const hits = object.properties.filter(
    (p): p is ts.PropertyAssignment =>
      ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === name,
  );
  assert.equal(hits.length, 1, `${where} states \`${name}\` ${hits.length} times, expected once`);
  return hits[0].initializer;
}

function block(name: "openGraph" | "twitter"): ts.ObjectLiteralExpression {
  const metadata = topLevelConsts().get("metadata");
  assert.ok(metadata?.length === 1, `${FILE} should export one \`metadata\``);
  assert.ok(ts.isObjectLiteralExpression(metadata[0]), "`metadata` should be an object literal");
  const value = property(metadata[0], name, "metadata");
  assert.ok(ts.isObjectLiteralExpression(value), `metadata.${name} should be an object literal`);
  return value;
}

const description = (name: "openGraph" | "twitter") => property(block(name), "description", `metadata.${name}`);

test("the fallback og:description and twitter:description are one named sentence", () => {
  const og = description("openGraph");
  const twitter = description("twitter");

  // A shared name, not two literals that happen to match today: the defect was
  // one of two matching literals being rewritten.
  assert.ok(
    ts.isIdentifier(og),
    `metadata.openGraph.description should name a shared constant, found ${og.getText(TREE)}`,
  );
  assert.ok(
    ts.isIdentifier(twitter),
    `metadata.twitter.description should name a shared constant, found ${twitter.getText(TREE)}`,
  );
  assert.equal(twitter.text, og.text, "the two blocks name different constants, so they can drift apart again");
});

test("that sentence is one plain string, declared once", () => {
  const og = description("openGraph");
  assert.ok(ts.isIdentifier(og));

  const declared = topLevelConsts().get(og.text) ?? [];
  assert.equal(declared.length, 1, `\`${og.text}\` should be declared once at the top of ${FILE}`);
  const value = declared[0];
  assert.ok(
    ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value),
    `\`${og.text}\` should be a plain string, found ${value.getText(TREE)}`,
  );
  // Long enough to be a sentence and short enough for the card to show whole.
  assert.ok(value.text.length >= 60 && value.text.length <= 200, `${value.text.length} characters`);
  assert.equal(value.text, value.text.trim());
});

test("the retired twitter sentence is gone from the layout's code", () => {
  const code = withoutComments(SOURCE);
  assert.ok(!code.includes("actually remember them on exam day"), "the old twitter:description is still in the layout");

  // The page's own meta description is a different field with its own wording,
  // and the brief for this change left it alone. It should still be a literal.
  const metadata = topLevelConsts().get("metadata")![0] as ts.ObjectLiteralExpression;
  const page = property(metadata, "description", "metadata");
  assert.ok(ts.isStringLiteral(page), "metadata.description should still be its own string");
  assert.ok(page.text.startsWith("Paste your notes, a PDF or a YouTube lecture"));
});
