import { proseLinesOf } from "@/lib/model-prose";

/**
 * A stored field of a pack, drawn as the words a student reads.
 *
 * The pack page got this in w47 and kept its own copy. The screens a pack is
 * seen on before that one did not: /upload and /notes, where a new account
 * watches its first own pack being written, and the public shared-pack page,
 * where a stranger decides whether to sign up. All three put the field into
 * the page as stored, so "### The quadratic formula" was a heading with three
 * hashes on it, `**Complete the square**` kept its stars, and three "- " lines
 * ran together as one sentence. See lib/model-prose.ts for what a line loses
 * and what it never does.
 *
 * One line is the bare string it always was, so an ordinary card is the same
 * box it was measured as. Several are a block per line inside the caller's own
 * element: the type, colour and width are the caller's, and nothing here adds
 * a margin or a wrapper. A `span`, because two of the callers are inside a
 * `<button>`, where a `<p>` is not valid content.
 *
 * `text` is `unknown` on purpose. While a pack streams in, this is redrawn on
 * every chunk over rows that came out of a JSON parser, and a missing field
 * draws as nothing rather than taking the screen down.
 *
 * Read-only draws only. An edit box binds the raw field: what the student
 * saves is what they typed, markers and all.
 */
export function ModelProse({ text }: { text: unknown }) {
  const lines = proseLinesOf(text);
  if (lines.length <= 1) return <>{lines[0] ?? ""}</>;
  return <>{lines.map((line, i) => <span key={i} className="block">{line}</span>)}</>;
}
