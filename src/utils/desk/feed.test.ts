import assert from "node:assert/strict";
import { test } from "node:test";
import { changeSummary, provisionFeedItems } from "./feed-items.ts";

const pair = (status: "unchanged" | "modified" | "added" | "deleted") => ({ status });
const docs: Record<string, { label: string; date: string }> = {
	a: { label: "AI Act, as adopted", date: "2024-07-12" },
	b: { label: "AI Act, as amended & \"fixed\" <x>", date: "2026-07-27" },
	c: { label: "Third text", date: "2026-09-01" },
};
const lookup = (id: string) => docs[id];

test("changeSummary: plain words, only non-zero counts", () => {
	assert.equal(changeSummary([pair("modified")]), "1 passage changed.");
	assert.equal(
		changeSummary([pair("modified"), pair("modified"), pair("modified"), pair("added"), pair("deleted"), pair("deleted"), pair("unchanged")]),
		"3 passages changed, 1 added, 2 removed.",
	);
	assert.equal(changeSummary([pair("added"), pair("added")]), "2 added.");
	assert.equal(changeSummary([pair("deleted")]), "1 removed.");
	assert.equal(changeSummary([pair("unchanged")]), "");
});

test("provisionFeedItems: skips unchanged comparisons, newest first, midnight UTC, anchored link", () => {
	const items = provisionFeedItems(
		[
			{ from_doc: "a", to_doc: "b", pairs: [pair("modified"), pair("unchanged")] },
			{ from_doc: "b", to_doc: "c", pairs: [pair("unchanged")] },
			{ from_doc: "a", to_doc: "c", pairs: [pair("added")] },
		],
		lookup,
		"/desk/ai-act/art-50/",
	);
	assert.equal(items.length, 2);
	assert.equal(items[0]?.title, "Changed in Third text");
	assert.equal(items[0]?.link, "/desk/ai-act/art-50/#c-c");
	assert.equal(items[0]?.pubDate.toISOString(), "2026-09-01T00:00:00.000Z");
	assert.equal(items[0]?.description, "1 added.");
	assert.equal(items[1]?.title, "Changed in AI Act, as amended & \"fixed\" <x>");
	assert.equal(items[1]?.description, "1 passage changed.");
});

test("provisionFeedItems: a provision that never changed has no items", () => {
	assert.deepEqual(provisionFeedItems([], lookup, "/x/"), []);
	assert.deepEqual(provisionFeedItems([{ from_doc: "a", to_doc: "b", pairs: [pair("unchanged")] }], lookup, "/x/"), []);
});

test("provisionFeedItems: two texts on one date keep the newer comparison first", () => {
	const same = (id: string) => ({ label: id, date: "2026-01-01" });
	const items = provisionFeedItems(
		[
			{ from_doc: "x", to_doc: "p", pairs: [pair("added")] },
			{ from_doc: "p", to_doc: "q", pairs: [pair("added")] },
		],
		same,
		"/x/",
	);
	assert.deepEqual(items.map((i) => i.title), ["Changed in q", "Changed in p"]);
});

test("provisionFeedItems: a document missing from the corpus throws, naming it", () => {
	assert.throws(
		() => provisionFeedItems([{ from_doc: "a", to_doc: "zzz", pairs: [pair("added")] }], lookup, "/x/"),
		/zzz/,
	);
});
