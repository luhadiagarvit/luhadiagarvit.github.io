import { describe, expect, it, vi } from "vitest";
import { SEMANTIC_MIN_SCORE, dedupeByHash, deskCorsHeaders, handleDeskSearch, newestUnitPerHash, resolveNewestIds, rrfMerge, sanitizeFtsQuery } from "./desk-search";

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

type Row = Record<string, string>;

const UNITS: Record<string, Row> = {
	kw1: { unit_id: "kw1", text_hash: "hk1", locator: "Article 1", document_label: "Doc", url: "/desk/x/art-1/#u-kw1", text: "keyword one" },
	both: { unit_id: "both", text_hash: "hb", locator: "Article 2", document_label: "Doc", url: "/desk/x/art-2/#u-both", text: "in both" },
	sem1: { unit_id: "sem1", text_hash: "hs1", locator: "Article 3", document_label: "Doc", url: "/desk/x/art-3/#u-sem1", text: "semantic one" },
	// Same text as "both" in an older document.
	oldboth: { unit_id: "oldboth", text_hash: "hb", locator: "Article 2", document_label: "Old", url: "/desk/x/art-2/#u-oldboth", text: "in both" },
	low: { unit_id: "low", text_hash: "hl", locator: "Article 9", document_label: "Doc", url: "/desk/x/art-9/#u-low", text: "unrelated" },
};

function fakeEnv(opts: {
	ftsIds?: string[];
	matches?: { id: string; score: number }[];
	aiThrows?: boolean;
	vecThrows?: boolean;
	dbThrows?: string;
	limit?: "ok" | "over" | "throws" | "missing";
}) {
	const ftsIds = opts.ftsIds ?? [];
	const db = {
		prepare(sql: string) {
			return {
				bind: (...args: string[]) => ({
					all: async () => {
						if (opts.dbThrows && sql.includes(opts.dbThrows)) throw new Error("database down");
						if (sql.includes("units_fts")) return { results: ftsIds.map((unit_id) => ({ unit_id })) };
						if (sql.includes("SELECT unit_id, text_hash FROM units WHERE unit_id IN"))
							return { results: args.map((id) => UNITS[id]).filter(Boolean).map((r) => ({ unit_id: r.unit_id, text_hash: r.text_hash })) };
						if (sql.includes("WHERE text_hash IN"))
							// Newest first: non-"old" ids sort ahead of "oldboth".
							return {
								results: Object.values(UNITS)
									.filter((r) => args.includes(r.text_hash))
									.sort((a, b) => Number(a.unit_id.startsWith("old")) - Number(b.unit_id.startsWith("old")))
									.map((r) => ({ unit_id: r.unit_id, text_hash: r.text_hash })),
							};
						return { results: args.map((id) => UNITS[id]).filter(Boolean) };
					},
				}),
			};
		},
	};
	const limit = vi.fn(async (_: { key: string }) => {
		if (opts.limit === "throws") throw new Error("limiter down");
		return { success: opts.limit !== "over" };
	});
	return {
		DESK_SEARCH_LIMIT: opts.limit === "missing" ? undefined : { limit },
		DESK_DB: db,
		DESK_VEC: {
			query: async () => {
				if (opts.vecThrows) throw new Error("vectorize down");
				return { matches: opts.matches ?? [] };
			},
		},
		AI: {
			run: async () => {
				if (opts.aiThrows) throw new Error("ai down");
				return { data: [[0.1, 0.2]] };
			},
		},
	} as never;
}
const limitOf = (env: never) => (env as { DESK_SEARCH_LIMIT: { limit: ReturnType<typeof vi.fn> } }).DESK_SEARCH_LIMIT.limit;

const get = (q: string, env: never) =>
	handleDeskSearch(new Request(`https://luhadiagarvit.me/api/desk/search?q=${encodeURIComponent(q)}`), env);
const idsOf = async (res: Response) => ((await res.json()) as { results: { unit_id: string }[] }).results.map((r) => r.unit_id);

describe("handleDeskSearch", () => {
	it("merges keyword and semantic results and dedupes by text hash", async () => {
		const env = fakeEnv({
			ftsIds: ["kw1", "oldboth"],
			matches: [
				{ id: "hb", score: 0.9 },
				{ id: "hs1", score: 0.8 },
			],
		});
		const res = await get("ai systems", env);
		expect(res.status).toBe(200);
		const ids = await idsOf(res);
		// "both" and "oldboth" share a hash: one result, the newest unit.
		expect(ids).toEqual(["both", "kw1", "sem1"]);
	});

	it("drops semantic matches below the score floor", async () => {
		const env = fakeEnv({
			ftsIds: [],
			matches: [
				{ id: "hs1", score: SEMANTIC_MIN_SCORE + 0.1 },
				{ id: "hl", score: SEMANTIC_MIN_SCORE - 0.1 },
			],
		});
		expect(await idsOf(await get("zzz", env))).toEqual(["sem1"]);
	});

	it("still returns keyword results when the AI binding fails", async () => {
		const res = await get("keyword", fakeEnv({ ftsIds: ["kw1"], aiThrows: true }));
		expect(res.status).toBe(200);
		expect(await idsOf(res)).toEqual(["kw1"]);
	});

	it("still returns keyword results when Vectorize fails", async () => {
		const res = await get("keyword", fakeEnv({ ftsIds: ["kw1"], vecThrows: true }));
		expect(res.status).toBe(200);
		expect(await idsOf(res)).toEqual(["kw1"]);
	});

	it("rejects an over-long query with 400", async () => {
		const res = await get("a".repeat(201), fakeEnv({}));
		expect(res.status).toBe(400);
	});

	it("stops a visitor who searches too fast, and does not cache that", async () => {
		const res = await get("keyword", fakeEnv({ ftsIds: ["kw1"], limit: "over" }));
		expect(res.status).toBe(429);
		expect(await res.json()).toEqual({ error: "too fast" });
		expect(res.headers.get("Cache-Control")).toBeNull();
	});

	it("refuses before any search work, and still answers the site that asked", async () => {
		const env = fakeEnv({ ftsIds: ["kw1"], limit: "over" });
		const e = env as unknown as { DESK_DB: { prepare: () => unknown }; DESK_VEC: { query: () => unknown }; AI: { run: () => unknown } };
		const spies = [vi.spyOn(e.DESK_DB, "prepare"), vi.spyOn(e.DESK_VEC, "query"), vi.spyOn(e.AI, "run")];
		const res = await handleDeskSearch(new Request("https://luhadiagarvit.me/api/desk/search?q=ai", { headers: { Origin: "http://localhost:4321" } }), env);
		expect(res.status).toBe(429);
		expect(res.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:4321");
		for (const spy of spies) expect(spy).not.toHaveBeenCalled();
	});

	it("counts each visitor on their own, by address", async () => {
		const env = fakeEnv({});
		await handleDeskSearch(new Request("https://luhadiagarvit.me/api/desk/search?q=ai", { headers: { "CF-Connecting-IP": "1.2.3.4" } }), env);
		expect(limitOf(env)).toHaveBeenCalledWith({ key: "1.2.3.4" });
	});

	it("counts real searches only", async () => {
		const env = fakeEnv({});
		await handleDeskSearch(new Request("https://luhadiagarvit.me/api/desk/search", { method: "OPTIONS" }), env);
		await get("", env);
		await get("a".repeat(201), env);
		expect(limitOf(env)).not.toHaveBeenCalled();
	});

	it.each([["fails", "throws"], ["is missing", "missing"]] as const)("goes on searching when the limiter %s, and logs only a name", async (_n, limit) => {
		const spy = vi.spyOn(console, "error").mockImplementation(() => {});
		const res = await get("keyword", fakeEnv({ ftsIds: ["kw1"], limit }));
		expect(res.status).toBe(200);
		expect(await idsOf(res)).toEqual(["kw1"]);
		expect(spy.mock.calls).toEqual([[`desk-search limiter: ${limit === "throws" ? "Error" : "TypeError"}`]]);
		spy.mockRestore();
	});

	it.each([
		["keyword", { dbThrows: "units_fts" }],
		["semantic", { aiThrows: true }],
		["hydrate", { ftsIds: ["kw1"], dbThrows: "locator" }],
	])("logs only a name when the %s step fails: a message can quote the words searched", async (step, opts) => {
		const spy = vi.spyOn(console, "error").mockImplementation(() => {});
		await get("keyword", fakeEnv(opts));
		expect(spy.mock.calls).toEqual([[`desk-search ${step}: Error`]]);
		spy.mockRestore();
	});
});
