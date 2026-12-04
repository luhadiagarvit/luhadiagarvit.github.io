import assert from "node:assert/strict";
import { test } from "node:test";
import { dropSeparatorPairs, isSeparator } from "./separator.ts";

test("a line of underscores is a separator", () => {
	assert.equal(isSeparator("_"), true);
	assert.equal(isSeparator("__________"), true);
});

test("spaces around the underscores do not matter", () => {
	assert.equal(isSeparator("  __________ \n"), true);
});

test("a row of dashes is a placeholder, not a separator", () => {
	assert.equal(isSeparator("-----"), false);
	assert.equal(isSeparator("———"), false);
});

test("empty and blank text are not separators", () => {
	assert.equal(isSeparator(""), false);
	assert.equal(isSeparator("   "), false);
});

test("underscores with anything else are not separators", () => {
	for (const t of ["__a__", "_1_", "__ __", "___-", "___.", "x___", "(___)"]) assert.equal(isSeparator(t), false, t);
});

const texts: Record<string, string> = { s1: "_____", s2: "__", t: "Text.", b: "  " };
const textOf = (id: string) => texts[id];
const pair = (from_unit: string | null, to_unit: string | null) => ({ from_unit, to_unit });

test("pairs whose sides are each missing or a separator are dropped", () => {
	const kept = dropSeparatorPairs(
		[pair("s1", "s2"), pair("s1", null), pair(null, "s2"), pair("s1", "t"), pair("t", null), pair("b", "b"), pair(null, null)],
		textOf,
	);
	assert.deepEqual(kept, [pair("s1", "t"), pair("t", null), pair("b", "b")]);
});

import { hideSeparators, hideSeparatorsInDigestItems } from "./separator.ts";

test("hideSeparators removes separator ids from every version and their pairs from every comparison", () => {
	const p = {
		key: "art-1",
		title: "T",
		versions: { a: ["t", "s1"], b: ["s2"], c: ["t"] },
		comparisons: [{ from_doc: "a", to_doc: "b", pairs: [pair("s1", "s2"), pair("t", null)] }],
	};
	const out = hideSeparators(p, textOf);
	assert.deepEqual(out.versions, { a: ["t"], b: [], c: ["t"] });
	assert.deepEqual(out.comparisons[0]?.pairs, [pair("t", null)]);
	assert.equal(out.key, "art-1");
	assert.deepEqual(p.versions.a, ["t", "s1"]);
});

test("digest items: separator pairs go; an item left empty goes; an item that was empty stays", () => {
	const items = [
		{ id: 1, pairs: [pair("s1", "s2")] },
		{ id: 2, pairs: [pair("s1", "s2"), pair("t", null)] },
		{ id: 3, pairs: [] as ReturnType<typeof pair>[] },
	];
	const out = hideSeparatorsInDigestItems(items, textOf);
	assert.deepEqual(out.map((i) => i.id), [2, 3]);
	assert.deepEqual(out[0]?.pairs, [pair("t", null)]);
});
