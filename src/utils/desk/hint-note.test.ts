import assert from "node:assert/strict";
import { test } from "node:test";
import { hintNote } from "./hint-note.ts";

const locators: Record<string, string> = { u1: "Art. 25(2)", u2: "Art. 50(4)" };
const locatorOf = (id: string) => locators[id];
const ops: [string, string][] = [["eq", "x"]];

test("hintNote: an added clause says where most of its words already were", () => {
	const pair = { from_unit: null, to_unit: "n1", from_hint: { unit: "u1", share: 0.9, ops } };
	assert.equal(hintNote(pair as never, locatorOf), "Most of these words were already in Art. 25(2).");
});

test("hintNote: a removed clause says where most of its words are now", () => {
	const pair = { from_unit: "o1", to_unit: null, to_hint: { unit: "u2", share: 0.9 } };
	assert.equal(hintNote(pair as never, locatorOf), "Most of these words are now in Art. 50(4).");
});

test("hintNote: no note without a hint, or when the hinted unit is unknown", () => {
	assert.equal(hintNote({ from_unit: null, to_unit: "n1" } as never, locatorOf), "");
	assert.equal(hintNote({ from_unit: null, to_unit: "n1", from_hint: { unit: "zz", share: 0.9, ops } } as never, locatorOf), "");
	assert.equal(hintNote({ from_unit: "o1", to_unit: null, to_hint: { unit: "zz", share: 0.9 } } as never, locatorOf), "");
});

test("hintNote: a note that names the clause's own label says which text", () => {
	const added = { from_unit: null, to_unit: "n1", from_hint: { unit: "u1", share: 0.9, ops } };
	assert.equal(hintNote(added as never, locatorOf, "Art. 25(2)"), "Most of these words were already in Art. 25(2) of the older text.");
	const removed = { from_unit: "o1", to_unit: null, to_hint: { unit: "u2", share: 0.9 } };
	assert.equal(hintNote(removed as never, locatorOf, "Art. 50(4)"), "Most of these words are now in Art. 50(4) of the newer text.");
});

test("hintNote: a different own label leaves the text unchanged", () => {
	const added = { from_unit: null, to_unit: "n1", from_hint: { unit: "u1", share: 0.9, ops } };
	assert.equal(hintNote(added as never, locatorOf, "Art. 26(1)"), "Most of these words were already in Art. 25(2).");
});
