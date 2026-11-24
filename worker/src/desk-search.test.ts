import { describe, expect, it } from "vitest";
import { dedupeByHash, deskCorsHeaders, newestUnitPerHash, resolveNewestIds, rrfMerge, sanitizeFtsQuery } from "./desk-search";

describe("sanitizeFtsQuery", () => {
	it("strips operators and quotes tokens", () => {
		expect(sanitizeFtsQuery('"art. 5" -bans OR *')).toBe('"art" "5" "bans" "OR"');
		expect(sanitizeFtsQuery("(((NEAR")).toBe('"NEAR"');
	});
	it("returns null when no tokens", () => {
		expect(sanitizeFtsQuery("***")).toBeNull();
		expect(sanitizeFtsQuery("")).toBeNull();
	});
	it("caps at 12 tokens", () => {
		expect(sanitizeFtsQuery(Array(13).fill("w").join(" "))!.split(" ").length).toBe(12);
	});
	it("keeps unicode letters", () => {
		expect(sanitizeFtsQuery("été 2027")).toBe('"été" "2027"');
	});
});

describe("rrfMerge", () => {
	it("ranks ids present in both lists first", () => {
		expect(rrfMerge([["a", "b"], ["b", "c"]])).toEqual(["b", "a", "c"]);
	});
	it("handles empty lists", () => {
		expect(rrfMerge([[], []])).toEqual([]);
	});
});

describe("newestUnitPerHash", () => {
	it("keeps the first (newest) unit per hash, rows pre-sorted date desc", () => {
		const rows = [
			{ unit_id: "new", text_hash: "h1" },
			{ unit_id: "old", text_hash: "h1" },
			{ unit_id: "x", text_hash: "h2" },
		];
		expect(newestUnitPerHash(rows)).toEqual(new Map([["h1", "new"], ["h2", "x"]]));
	});
});

describe("deskCorsHeaders", () => {
	it("echoes allowed origins", () => {
		expect(deskCorsHeaders("https://luhadiagarvit.me")["Access-Control-Allow-Origin"]).toBe("https://luhadiagarvit.me");
		expect(deskCorsHeaders("http://localhost:4321")["Access-Control-Allow-Origin"]).toBe("http://localhost:4321");
	});
	it("omits the header for other or missing origins", () => {
		expect("Access-Control-Allow-Origin" in deskCorsHeaders("https://evil.example")).toBe(false);
		expect("Access-Control-Allow-Origin" in deskCorsHeaders(null)).toBe(false);
	});
});

describe("duplicate text across versions", () => {
	it("old-version keyword hit + new-version semantic hit collapse to the newest unit", () => {
		const idToHash = new Map([["old", "h1"], ["other", "h2"]]);
		const newest = new Map([["h1", "new"], ["h2", "other"]]);
		const keyword = resolveNewestIds(["old", "other"], idToHash, newest);
		expect(keyword).toEqual(["new", "other"]);
		const merged = rrfMerge([keyword, ["new"]]);
		expect(merged).toEqual(["new", "other"]);
	});
	it("resolveNewestIds drops identical text under several documents", () => {
		const idToHash = new Map([["a", "h"], ["b", "h"]]);
		expect(resolveNewestIds(["a", "b"], idToHash, new Map([["h", "a"]]))).toEqual(["a"]);
	});
	it("dedupeByHash keeps the first row per hash", () => {
		const rows = [
			{ unit_id: "new", text_hash: "h1" },
			{ unit_id: "old", text_hash: "h1" },
			{ unit_id: "x", text_hash: "h2" },
		];
		expect(dedupeByHash(rows).map((r) => r.unit_id)).toEqual(["new", "x"]);
	});
});
