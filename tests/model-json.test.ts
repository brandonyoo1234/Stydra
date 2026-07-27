/**
 * The three primitives every AI route now reads its own response through.
 *
 * The rule they encode: a field is usable if a student could read it, and a
 * field that reaches React unusable is not a bad render but a thrown error.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrayItems, displayText, objectFields } from "../lib/model-json";

test("a string is itself, trimmed", () => {
  assert.equal(displayText("  hello  "), "hello");
});

test("whitespace is nothing", () => {
  assert.equal(displayText(""), null);
  assert.equal(displayText("   \n\t "), null);
});

test("a finite number is readable, an infinite one isn't", () => {
  assert.equal(displayText(1859), "1859");
  assert.equal(displayText(0), "0");
  assert.equal(displayText(-2.5), "-2.5");
  assert.equal(displayText(NaN), null);
  assert.equal(displayText(Infinity), null);
});

test("nothing else is text", () => {
  // `String({})` is "[object Object]", which is worse in front of a student
  // than the field being absent.
  for (const junk of [null, undefined, {}, [], true, false, () => "x"]) {
    assert.equal(displayText(junk), null, String(junk));
  }
});

test("objectFields accepts only plain objects", () => {
  assert.deepEqual(objectFields({ a: 1 }), { a: 1 });
  assert.equal(objectFields([1, 2]), null);
  assert.equal(objectFields(null), null);
  assert.equal(objectFields("{}"), null);
  assert.equal(objectFields(7), null);
});

test("arrayItems turns a non-list into an empty list rather than throwing", () => {
  assert.deepEqual(arrayItems([1, 2]), [1, 2]);
  assert.deepEqual(arrayItems(undefined), []);
  assert.deepEqual(arrayItems({ length: 2 }), []);
  assert.deepEqual(arrayItems("ab"), []);
});
