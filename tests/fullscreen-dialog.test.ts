import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeAction, wrapTabStop } from "../lib/use-fullscreen-dialog";

/** Escape pressed with nothing focused — the ordinary case. */
const bare = {
  composing: false,
  defaultPrevented: false,
  inside: false,
  fromBody: true,
  tagName: "BODY" as string | null,
};

test("Escape with nothing focused closes the session", () => {
  assert.equal(escapeAction(bare), "dismiss");
});

test("Escape from a control inside the session closes it", () => {
  assert.equal(escapeAction({ ...bare, inside: true, fromBody: false, tagName: "BUTTON" }), "dismiss");
  assert.equal(escapeAction({ ...bare, inside: true, fromBody: false, tagName: "DIV" }), "dismiss");
});

test("Escape typed into the AI tutor belongs to the tutor", () => {
  // The tutor is mounted over the study session on every route but is not
  // inside it. Ending the session out from under someone asking a question
  // about the card they are looking at is not what they pressed Escape for.
  assert.equal(
    escapeAction({ ...bare, inside: false, fromBody: false, tagName: "TEXTAREA" }),
    "ignore"
  );
  assert.equal(
    escapeAction({ ...bare, inside: false, fromBody: false, tagName: "BUTTON" }),
    "ignore"
  );
});

test("Escape mid-composition is the IME's, in every language that needs one", () => {
  // Japanese, Chinese and Hindi are three of the nine locales, and composing is
  // the normal way to type in them. Escape cancels the character being built.
  assert.equal(escapeAction({ ...bare, composing: true }), "ignore");
  assert.equal(
    escapeAction({ ...bare, composing: true, inside: true, fromBody: false, tagName: "TEXTAREA" }),
    "ignore"
  );
});

test("Escape already handled nearer the target is not handled again", () => {
  assert.equal(escapeAction({ ...bare, defaultPrevented: true }), "ignore");
});

test("the first Escape in the recall answer box steps out, it doesn't throw the answer away", () => {
  const typing = { ...bare, inside: true, fromBody: false, tagName: "TEXTAREA" as string | null };
  assert.equal(escapeAction(typing), "blur");
  // Blurred, the next Escape comes from the dialog container and exits.
  assert.equal(escapeAction({ ...typing, tagName: "DIV" }), "dismiss");
});

test("Tab off the last control comes back to the first", () => {
  assert.equal(wrapTabStop(4, 3, false), 0);
  assert.equal(wrapTabStop(4, 0, true), 3);
});

test("Tab in the middle of the dialog is left to the browser", () => {
  assert.equal(wrapTabStop(4, 1, false), null);
  assert.equal(wrapTabStop(4, 2, true), null);
});

test("Tab from behind the overlay is pulled back into it", () => {
  // The study session is a sibling of the page it covers, so without this the
  // tab order walks into controls hidden behind an opaque panel and a keyboard
  // user has no way to see where focus went.
  assert.equal(wrapTabStop(4, -1, false), 0);
  assert.equal(wrapTabStop(4, -1, true), 3);
});

test("a single control keeps focus to itself", () => {
  assert.equal(wrapTabStop(1, 0, false), 0);
  assert.equal(wrapTabStop(1, 0, true), 0);
});

test("a dialog with nothing focusable doesn't fight the browser", () => {
  assert.equal(wrapTabStop(0, -1, false), null);
  assert.equal(wrapTabStop(0, -1, true), null);
});
