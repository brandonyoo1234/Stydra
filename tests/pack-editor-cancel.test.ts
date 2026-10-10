/**
 * Cancel in the pack editor has to put the pack back.
 *
 * The editor types straight into the state the whole screen reads: the title in
 * the header, the study guide, the key concepts and the cards. Cancel was
 * `setEditMode(false)` and nothing else, so a rewrite the student had just
 * decided against stayed on screen looking saved, "Export cards" wrote it into
 * the CSV, and the next Save — of some later, unrelated edit — wrote it to the
 * database.
 *
 * The rule is derived from the save rather than from a list of fields: whatever
 * the editor sends to `packs` is what Cancel has to restore, so a fifth
 * editable field is covered by the sweep the moment it is saveable. And because
 * a Cancel that really does undo is a Cancel that can lose twenty minutes of
 * typing to a mis-tap, it has to ask first, the way `/notes` and `/upload` do.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockEnd, src, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

/** Every named function in the file, minus the ones that merely contain others. */
function functions(source: string): { name: string; body: string }[] {
  const all: { name: string; body: string }[] = [];
  for (const m of source.matchAll(/\bfunction (\w+)\s*\([^)]*\)\s*\{/g)) {
    all.push({ name: m[1], body: source.slice(m.index + m[0].length - 1, blockEnd(source, m.index + m[0].length - 1)) });
  }
  return all.filter((f) => !all.some((g) => g !== f && f.body.includes(`function ${g.name}(`)));
}

const setterFor = (field: string) => `set${field[0].toUpperCase()}${field.slice(1)}`;

/**
 * The pack fields the editor writes back — read off the update it sends.
 *
 * `study_guide: studyGuide` is a column name and a state name; the state name
 * is the one Cancel has to restore, so it is the value side that is read.
 *
 * The page no longer sends a literal: it sends `changedColumns(before, {...})`,
 * the columns that differ from what Edit opened on (lib/pack-edit.ts). What
 * Cancel has to restore is still every field Save could send, so when the
 * update is a name, the fields are read off the draft that name was built from.
 */
function savedFields(source: string): string[] {
  const save = functions(source).find((f) => f.body.includes("setEditMode(false)") && f.body.includes(".update("));
  assert.ok(save, "nothing in this screen saves the editor any more");
  let from = save.body.indexOf(".update(");
  const named = /^\.update\((\w+)\)/.exec(save.body.slice(from))?.[1];
  if (named) {
    const built = new RegExp(`\\bconst ${named} = changedColumns\\(\\w+,\\s*\\{`).exec(save.body);
    assert.ok(built, `the save sends \`${named}\`, and nothing here says which fields that is built from`);
    from = built.index + built[0].length - 1;
  }
  const open = save.body.indexOf("{", from);
  const body = save.body.slice(open + 1, blockEnd(save.body, open) - 1);
  // A draft handed to changedColumns is a PackDraft, whose keys are the state
  // names themselves; its value side may be a local made from the state (the
  // cards without the blank one Add left at the end), which no setter restores.
  const side = (entry: string) => (named ? entry.split(":")[0] : entry.split(":").pop()!);
  return body.split(",").map((entry) => side(entry).trim()).filter((name) => /^[a-z]\w*$/.test(name));
}

/** The controls whose click runs `fn`, tag and label together. */
function buttons(source: string, fn: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(new RegExp(`onClick=\\{${fn}\\}`, "g"))) {
    const start = source.lastIndexOf("<button", m.index);
    if (start < 0) continue;
    out.push(source.slice(start, source.indexOf("</button>", tagEnd(source, start))));
  }
  return out;
}

/**
 * What is wrong with the way this screen leaves its editor, or null.
 *
 * A pure predicate, with its own counterexamples below: a rule that has only
 * ever met the source it was written against can be weakened without anything
 * noticing.
 */
function cancelFault(source: string): string | null {
  const fields = savedFields(source);
  if (fields.length === 0) return "the editor saves nothing, so there is nothing to check";

  const opens = functions(source).filter((f) => f.body.includes("setEditMode(true)"));
  if (opens.length === 0) return "nothing opens the editor";
  for (const open of opens) {
    for (const field of fields) {
      if (!new RegExp(`\\b${field}\\b`).test(open.body)) return `${open.name} opens the editor without keeping \`${field}\``;
    }
  }

  const closers = functions(source).filter((f) => f.body.includes("setEditMode(false)") && !f.body.includes(".update("));
  if (closers.length === 0) return "nothing leaves the editor without saving";
  for (const closer of closers) {
    const restores = fields.map((field) => ({ field, at: closer.body.indexOf(`${setterFor(field)}(`) }));
    const missing = restores.find((r) => r.at < 0);
    if (missing) return `${closer.name} leaves the editor with the rewritten \`${missing.field}\` still on screen`;

    const asks = closer.body.indexOf("return;");
    const firstRestore = Math.min(...restores.map((r) => r.at));
    if (asks < 0 || asks > firstRestore) return `${closer.name} throws the rewrite away on one press`;
    const looked = closer.body.slice(0, asks);
    const unread = fields.find((field) => !new RegExp(`\\b${field}\\b`).test(looked));
    if (unread) return `${closer.name} asks without having looked at whether \`${unread}\` changed`;
    const flag = /set(\w+)\(true\)/.exec(looked)?.[1];
    if (!flag) return `${closer.name} returns early without remembering that it asked`;
    const held = `${flag[0].toLowerCase()}${flag.slice(1)}`;

    const pressed = buttons(source, closer.name);
    if (pressed.length === 0) return `nothing on screen runs ${closer.name}`;
    for (const button of pressed) {
      if (!new RegExp(`\\b${held}\\s*\\?\\s*t\\(`).test(button)) return `the button running ${closer.name} asks nothing the second press answers`;
    }
  }
  return null;
}

/** A synthetic pack screen, one knob per way of getting this wrong. */
function screen({
  open = "setBefore({ title, studyGuide, keyConcepts, flashcards });",
  changed = "const changed = JSON.stringify(kept) !== JSON.stringify({ title, studyGuide, keyConcepts, flashcards });",
  ask = "if (changed && !confirmCancel) { setConfirmCancel(true); return; }",
  restore = "setTitle(kept.title); setStudyGuide(kept.studyGuide); setKeyConcepts(kept.keyConcepts); setFlashcards(kept.flashcards);",
  label = "{confirmCancel ? t(\"pack.cancelConfirm\") : t(\"common.cancel\")}",
} = {}): string {
  return `
function startEdits() {
  ${open}
  setEditMode(true);
}
function cancelEdits() {
  ${changed}
  ${ask}
  ${restore}
  setEditMode(false);
}
async function saveEdits() {
  const result = await supabase.from("packs")
    .update({ title, study_guide: studyGuide, key_concepts: keyConcepts, flashcards })
    .eq("id", pack.id);
  if (wroteNothing(result)) return;
  setEditMode(false);
}
function Screen() {
  return (<div>
    <button onClick={cancelEdits}>${label}</button>
    <button onClick={startEdits}>{t("pack.edit")}</button>
  </div>);
}
`;
}

test("the rule reads the fields off the save, not off a list of its own", () => {
  assert.deepEqual(savedFields(screen()), ["title", "studyGuide", "keyConcepts", "flashcards"]);
  assert.deepEqual(savedFields(PAGE), ["title", "studyGuide", "keyConcepts", "flashcards"]);
});

test("the rule can tell a Cancel that undoes from one that only closes the editor", () => {
  assert.equal(cancelFault(screen()), null);

  assert.match(
    cancelFault(screen({ restore: "" })) ?? "",
    /still on screen/,
    "closing the editor over the rewrite is what this whole test is about"
  );
  assert.match(
    cancelFault(screen({ restore: "setTitle(kept.title); setStudyGuide(kept.studyGuide); setKeyConcepts(kept.keyConcepts);" })) ?? "",
    /rewritten `flashcards` still on screen/,
    "three of four fields is a Cancel that leaves the edited cards to be exported and saved"
  );
  assert.match(
    cancelFault(screen({ open: "setBefore({ title, studyGuide, keyConcepts });" })) ?? "",
    /without keeping `flashcards`/,
    "a snapshot missing a field cannot restore it, however carefully Cancel asks for it back"
  );
  assert.match(
    cancelFault(screen({ changed: "const changed = true;" })) ?? "",
    /without having looked at whether/,
    "asking every time is asking about nothing — two presses to leave an editor nobody typed in"
  );
  assert.match(
    cancelFault(screen({ ask: "" })) ?? "",
    /on one press/,
    "a Cancel that really undoes sits beside Save and destroys twenty minutes of typing"
  );
  assert.match(
    cancelFault(screen({ label: "{t(\"common.cancel\")}" })) ?? "",
    /asks nothing the second press answers/,
    "a button that says Cancel twice has not asked anything — the student presses it twice for one Cancel"
  );
});

test("Cancel in the pack editor puts back everything Save would have sent", () => {
  assert.equal(cancelFault(PAGE), null);
});
