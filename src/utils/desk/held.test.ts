import assert from "node:assert/strict";
import { test } from "node:test";
import { charOrigins, heldNames, heldShade, heldUnits, toRuns } from "./held.ts";
import type { DiffOp, PairChange, Provision } from "./types.ts";

const pair = (from_unit: string | null, to_unit: string | null, ops: DiffOp[]): PairChange => ({
	from_unit,
	to_unit,
	status: !from_unit ? "added" : !to_unit ? "deleted" : ops.every(([k]) => k === "eq") ? "unchanged" : "modified",
	ops,
	tags: [],
});

// One clause through three texts: "the " added in c, " for six months" added in a; "removed" taken out in a.
const TEXT: Record<string, string> = {
	p1: "The provider shall keep logs.",
	c1: "The provider shall keep the logs removed.",
	a1: "The provider shall keep the logs for six months.",
	a2: "A new paragraph.",
};
const provision: Provision = {
	key: "art-1",
	title: "",
	versions: { p: ["p1"], c: ["c1"], a: ["a1", "a2"] },
	// Listed out of order, with a comparison from a text where the article did not exist yet:
	// each step must be found by its documents, never by its position.
	comparisons: [
		{
			from_doc: "c",
			to_doc: "a",
			pairs: [
				pair("c1", "a1", [["eq", "The provider shall keep the logs"], ["del", " removed"], ["ins", " for six months"], ["eq", "."]]),
				pair(null, "a2", [["ins", "A new paragraph."]]),
			],
		},
		{ from_doc: "x", to_doc: "p", pairs: [pair(null, "p1", [["ins", "The provider shall keep logs."]])] },
		{ from_doc: "p", to_doc: "c", pairs: [pair("p1", "c1", [["eq", "The provider shall keep "], ["ins", "the "], ["eq", "logs"], ["ins", " removed"], ["eq", "."]])] },
	],
};
const textOf = (id: string) => TEXT[id] ?? "";

test("charOrigins: each new character points at the same character in the old text, or -1 if added", () => {
	assert.deepEqual(charOrigins([["eq", "ab"], ["del", "X"], ["ins", "YZ"], ["eq", "c"]]), [0, 1, -1, -1, 3]);
	assert.deepEqual(charOrigins([["ins", "new"]]), [-1, -1, -1]);
	assert.deepEqual(charOrigins([["del", "gone"]]), []);
});

test("charOrigins: a word that only gained or lost punctuation keeps its letters", () => {
	// The engine replaces whole words, so "service" -> "service," is a deletion and an insertion.
	assert.deepEqual(charOrigins([["eq", "a "], ["del", "service"], ["ins", "service,"], ["eq", " b"]]), [0, 1, 2, 3, 4, 5, 6, 7, 8, -1, 9, 10]);
	assert.deepEqual(charOrigins([["ins", "x,"], ["del", "x"]]), [0, -1]);
	// Different letters: a real change.
	assert.deepEqual(charOrigins([["del", "service"], ["ins", "services"]]), [-1, -1, -1, -1, -1, -1, -1, -1]);
});

test("charOrigins: a character outside the basic plane counts as new and does not shift the letters after it", () => {
	// "\u{1D400}" takes two UTF-16 units; "a" and "b" keep their own places in the older text.
	assert.deepEqual(charOrigins([["del", "\u{1D400}ab"], ["ins", "\u{1D400}a,b"]]), [-1, -1, 2, -1, 3]);
});

test("toRuns: a word is as new as its newest letter, spaces go with the newer side, equal neighbours merge", () => {
	// o l d _ m i x e d , _ n e w
	const since = [0, 0, 0, 0, 0, 0, 1, 0, 0, 2, 0, 2, 2, 2];
	assert.deepEqual(toRuns("old mixed, new", since), [
		{ text: "old", since: 0 },
		{ text: " mixed,", since: 1 },
		{ text: " new", since: 2 },
	]);
	assert.deepEqual(toRuns("a b", [0, 0, 0]), [{ text: "a b", since: 0 }]);
	// A token with no letter or digit takes its newest character.
	assert.deepEqual(toRuns("x —", [0, 0, 1]), [
		{ text: "x", since: 0 },
		{ text: " —", since: 1 },
	]);
	assert.deepEqual(toRuns("", []), []);
});

test("heldUnits: follows the published pairs back; words keep the oldest text they stood in unchanged", () => {
	assert.deepEqual(heldUnits(provision, ["p", "c", "a"], textOf), [
		{
			id: "a1",
			runs: [
				{ text: "The provider shall keep", since: 0 },
				{ text: " the ", since: 1 },
				{ text: "logs", since: 0 },
				{ text: " for six months.", since: 2 },
			],
		},
		{ id: "a2", runs: [{ text: "A new paragraph.", since: 2 }] },
	]);
});

test("heldUnits: a word put back after it was taken out counts from when it came back", () => {
	const back: Provision = {
		key: "art-2",
		title: "",
		versions: { p: ["p1"], c: ["c1"], a: ["a1"] },
		comparisons: [
			{ from_doc: "p", to_doc: "c", pairs: [pair("p1", "c1", [["eq", "keep "], ["del", "logs"], ["ins", "files"]])] },
			{ from_doc: "c", to_doc: "a", pairs: [pair("c1", "a1", [["eq", "keep "], ["del", "files"], ["ins", "logs"]])] },
		],
	};
	const t: Record<string, string> = { p1: "keep logs", c1: "keep files", a1: "keep logs" };
	assert.deepEqual(heldUnits(back, ["p", "c", "a"], (id) => t[id] ?? ""), [
		{ id: "a1", runs: [{ text: "keep", since: 0 }, { text: " logs", since: 2 }] },
	]);
});

test("heldUnits: a comma added to an old word does not make it look new", () => {
	const comma: Provision = {
		key: "art-3",
		title: "",
		versions: { p: ["p1"], c: ["c1"], a: ["a1"] },
		comparisons: [
			{ from_doc: "p", to_doc: "c", pairs: [pair("p1", "c1", [["eq", "keep "], ["del", "logs"], ["ins", "logs,"]])] },
			{ from_doc: "c", to_doc: "a", pairs: [pair("c1", "a1", [["eq", "keep logs,"]])] },
		],
	};
	const t: Record<string, string> = { p1: "keep logs", c1: "keep logs,", a1: "keep logs," };
	assert.deepEqual(heldUnits(comma, ["p", "c", "a"], (id) => t[id] ?? ""), [{ id: "a1", runs: [{ text: "keep logs,", since: 0 }] }]);
});

test("heldUnits: fails loudly when a published change does not rebuild either of its texts", () => {
	const wrongNew = (id: string) => (id === "a1" ? "The provider shall keep the logs for a year." : textOf(id));
	assert.throws(() => heldUnits(provision, ["p", "c", "a"], wrongNew), /does not rebuild/);
	// The oldest text: no later step would notice.
	const wrongOld = (id: string) => (id === "p1" ? "The provider shall keep files." : textOf(id));
	assert.throws(() => heldUnits(provision, ["p", "c", "a"], wrongOld), /does not rebuild/);
});

test("heldUnits: fails loudly on a unit with no pair, a step that is not older, or a text outside the versions", () => {
	const t = (id: string) => (id.endsWith("1") ? "same" : "");
	const same = (from: string | null, to: string): PairChange => pair(from, to, [["eq", "same"]]);
	const build = (comparisons: Provision["comparisons"]): Provision => ({
		key: "art-4",
		title: "",
		versions: { p: ["p1"], c: ["c1"], a: ["a1"], m: ["m1"] },
		comparisons,
	});
	const V = ["p", "c", "a", "m"];
	const noPair = build([{ from_doc: "a", to_doc: "m", pairs: [] }]);
	assert.throws(() => heldUnits(noPair, V, t), /no pair/);
	// a -> m, c -> a, then a step from a back into c: it must stop, not loop.
	const loop = build([
		{ from_doc: "a", to_doc: "m", pairs: [same("a1", "m1")] },
		{ from_doc: "c", to_doc: "a", pairs: [same("c1", "a1")] },
		{ from_doc: "a", to_doc: "c", pairs: [same("a1", "c1")] },
	]);
	assert.throws(() => heldUnits(loop, V, t), /older/);
	const outside = build([{ from_doc: "x", to_doc: "m", pairs: [same("x1", "m1")] }]);
	assert.throws(() => heldUnits(outside, V, t), /not a version/);
});

test("heldShade: 0 for words new in the newest text, 1 for words in every version, even steps between", () => {
	assert.equal(heldShade(3, 4), 0);
	assert.equal(heldShade(2, 4), 0.33);
	assert.equal(heldShade(1, 4), 0.67);
	assert.equal(heldShade(0, 4), 1);
	assert.equal(heldShade(1, 3), 0.5);
});

test("heldNames: 'since' a year, 'new in' for the newest; a repeated year shows the date as the site writes it", () => {
	const DAYS: Record<string, string> = { "2026-03-13": "13 March 2026", "2026-07-24": "24 July 2026" };
	const format = (iso: string) => DAYS[iso] ?? iso;
	assert.deepEqual(heldNames(["2021-04-21", "2022-12-06", "2024-07-12", "2026-07-27"], format), [
		"since 2021",
		"since 2022",
		"since 2024",
		"new in 2026",
	]);
	assert.deepEqual(heldNames(["2025-11-19", "2026-03-13", "2026-07-24"], format), [
		"since 2025",
		"since 13 March 2026",
		"new on 24 July 2026",
	]);
});

// Clause c2 was split off p1 between p and c: most of its words stood in p1, which c1 kept only in part.
const SPLIT_TEXT: Record<string, string> = {
	p1: "The provider shall keep logs and tell the office.",
	c1: "The provider shall keep logs.",
	c2: "tell the office now.",
};
const HINT_OPS: DiffOp[] = [["del", "The provider shall keep logs and "], ["eq", "tell the office"], ["del", "."], ["ins", " now."]];
const splitProvision = (hintOps: DiffOp[] = HINT_OPS, hintUnit = "p1"): Provision => ({
	key: "art-5",
	title: "",
	versions: { p: ["p1"], c: ["c1", "c2"] },
	comparisons: [
		{
			from_doc: "p",
			to_doc: "c",
			pairs: [
				pair("p1", "c1", [["eq", "The provider shall keep logs"], ["del", " and tell the office"], ["eq", "."]]),
				{ ...pair(null, "c2", [["ins", "tell the office now."]]), from_hint: { unit: hintUnit, share: 0.75, ops: hintOps } },
			],
		},
	],
});
const splitText = (id: string) => SPLIT_TEXT[id] ?? "";

test("heldUnits: follows a from_hint; words taken from the older clause keep its age, the rest are new", () => {
	const out = heldUnits(splitProvision(), ["p", "c"], splitText);
	assert.deepEqual(out[1], {
		id: "c2",
		runs: [
			{ text: "tell the office", since: 0 },
			{ text: " now.", since: 1 },
		],
	});
});

test("heldUnits: fails loudly when a hint's ops do not rebuild both texts", () => {
	const wrongNew: DiffOp[] = [["del", "The provider shall keep logs and "], ["eq", "tell the office"], ["del", "."], ["ins", " soon."]];
	assert.throws(() => heldUnits(splitProvision(wrongNew), ["p", "c"], splitText), /does not rebuild/);
	const wrongOld: DiffOp[] = [["del", "The provider keeps logs and "], ["eq", "tell the office"], ["del", "."], ["ins", " now."]];
	assert.throws(() => heldUnits(splitProvision(wrongOld), ["p", "c"], splitText), /does not rebuild/);
});

test("heldUnits: fails loudly when the hinted unit is not in the older document", () => {
	assert.throws(() => heldUnits(splitProvision(HINT_OPS, "q9"), ["p", "c"], (id) => (id === "q9" ? SPLIT_TEXT.p1 ?? "" : splitText(id))), /not in p/);
});
