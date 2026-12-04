export interface DeskSearchEnv {
	DESK_DB: D1Database;
	DESK_VEC: VectorizeIndex;
	AI: Ai;
	DESK_SEARCH_LIMIT: RateLimit;
}

const ALLOWED_ORIGINS = ["https://luhadiagarvit.me", "http://localhost:4321"];
const MAX_QUERY_CHARS = 200;
const MAX_TOKENS = 12;
const LIST_SIZE = 20;
const RESULT_SIZE = 10;
const SNIPPET_CHARS = 240;
// Vectorize matches scoring below this cosine similarity are dropped before rank fusion, so a
// nonsense query does not return ten unrelated clauses. bge-small-en-v1.5 scores run high, so
// 0.6 is a first value only: tune it after go-live from real queries.
export const SEMANTIC_MIN_SCORE = 0.6;

export function sanitizeFtsQuery(q: string): string | null {
	const tokens = (q.match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, MAX_TOKENS);
	if (tokens.length === 0) return null;
	return tokens.map((t) => `"${t}"`).join(" ");
}

export function rrfMerge(lists: string[][], k = 60): string[] {
	const scores = new Map<string, number>();
	for (const list of lists) {
		list.forEach((id, i) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + i + 1)));
	}
	return [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/** Rows must be ordered newest document first; the first unit seen per hash wins. */
export function newestUnitPerHash(rows: { unit_id: string; text_hash: string }[]): Map<string, string> {
	const out = new Map<string, string>();
	for (const r of rows) if (!out.has(r.text_hash)) out.set(r.text_hash, r.unit_id);
	return out;
}

/** Map unit ids to the newest unit of their text hash, dropping duplicates, keeping rank order. */
export function resolveNewestIds(
	ids: string[],
	idToHash: Map<string, string>,
	hashToNewest: Map<string, string>,
): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const id of ids) {
		const hash = idToHash.get(id);
		const resolved = (hash && hashToNewest.get(hash)) || id;
		if (!seen.has(resolved)) {
			seen.add(resolved);
			out.push(resolved);
		}
	}
	return out;
}

/** Keep the first row per text_hash (rows are in rank order, already newest-resolved). */
export function dedupeByHash<T extends { unit_id: string; text_hash: string }>(rows: T[]): T[] {
	const seen = new Set<string>();
	return rows.filter((r) => {
		if (seen.has(r.text_hash)) return false;
		seen.add(r.text_hash);
		return true;
	});
}

// Only the name: an error message could quote the words searched.
function logErr(where: string, e: unknown): void {
	console.error(`desk-search ${where}: ${(e as { name?: string })?.name ?? "Error"}`);
}

export function deskCorsHeaders(origin: string | null): Record<string, string> {
	const h: Record<string, string> = {
		"Access-Control-Allow-Methods": "GET, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type",
		"Access-Control-Max-Age": "86400",
		Vary: "Origin",
	};
	if (origin && ALLOWED_ORIGINS.includes(origin)) h["Access-Control-Allow-Origin"] = origin;
	return h;
}

interface UnitRow {
	text_hash: string;
	unit_id: string;
	locator: string;
	document_label: string;
	url: string;
	text: string;
}

function respond(body: unknown, status: number, origin: string | null, cache: boolean): Response {
	const headers: Record<string, string> = { "Content-Type": "application/json", ...deskCorsHeaders(origin) };
	if (cache) headers["Cache-Control"] = "public, max-age=300";
	return new Response(JSON.stringify(body), { status, headers });
}

async function keywordSearch(env: DeskSearchEnv, q: string): Promise<string[]> {
	const fts = sanitizeFtsQuery(q);
	if (!fts) return [];
	const { results } = await env.DESK_DB.prepare(
		"SELECT unit_id FROM units_fts WHERE units_fts MATCH ?1 ORDER BY bm25(units_fts) LIMIT 20",
	)
		.bind(fts)
		.all<{ unit_id: string }>();
	const ids = results.map((r) => r.unit_id);
	if (ids.length === 0) return [];
	const idToHash = await hashesFor(env, ids);
	const newest = await newestForHashes(env, [...new Set(idToHash.values())]);
	return resolveNewestIds(ids, idToHash, newest);
}

async function hashesFor(env: DeskSearchEnv, ids: string[]): Promise<Map<string, string>> {
	const ph = ids.map(() => "?").join(",");
	const { results } = await env.DESK_DB.prepare(`SELECT unit_id, text_hash FROM units WHERE unit_id IN (${ph})`)
		.bind(...ids)
		.all<{ unit_id: string; text_hash: string }>();
	return new Map(results.map((r) => [r.unit_id, r.text_hash]));
}

async function newestForHashes(env: DeskSearchEnv, hashes: string[]): Promise<Map<string, string>> {
	if (hashes.length === 0) return new Map();
	const ph = hashes.map(() => "?").join(",");
	const { results } = await env.DESK_DB.prepare(
		`SELECT unit_id, text_hash FROM units WHERE text_hash IN (${ph}) ORDER BY document_date DESC, unit_id`,
	)
		.bind(...hashes)
		.all<{ unit_id: string; text_hash: string }>();
	return newestUnitPerHash(results);
}

async function semanticSearch(env: DeskSearchEnv, q: string): Promise<string[]> {
	const emb = (await env.AI.run("@cf/baai/bge-small-en-v1.5", { text: [q], pooling: "cls" })) as {
		data?: number[][];
	};
	const vector = emb.data?.[0];
	if (!vector) return [];
	const matches = await env.DESK_VEC.query(vector, { topK: LIST_SIZE });
	const hashes = matches.matches.filter((m) => m.score >= SEMANTIC_MIN_SCORE).map((m) => m.id);
	if (hashes.length === 0) return [];
	const byHash = await newestForHashes(env, hashes);
	return hashes.map((h) => byHash.get(h)).filter((id): id is string => !!id);
}

export async function handleDeskSearch(request: Request, env: DeskSearchEnv): Promise<Response> {
	const origin = request.headers.get("Origin");
	if (request.method === "OPTIONS") {
		return new Response(null, { status: 204, headers: deskCorsHeaders(origin) });
	}
	if (request.method !== "GET") {
		return respond({ error: "method not allowed" }, 405, origin, false);
	}
	const q = (new URL(request.url).searchParams.get("q") ?? "").trim();
	if (q.length > MAX_QUERY_CHARS) return respond({ error: "query too long" }, 400, origin, false);
	if (q === "") return respond({ results: [] }, 200, origin, true);

	// Search costs nothing per call, so a broken limiter lets searches through (the chatbot's does not).
	try {
		const { success } = await env.DESK_SEARCH_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") ?? "unknown" });
		if (!success) return respond({ error: "too fast" }, 429, origin, false);
	} catch (e) {
		logErr("limiter", e);
	}

	const [keyword, semantic] = await Promise.all([
		keywordSearch(env, q).catch((e) => (logErr("keyword", e), [] as string[])),
		semanticSearch(env, q).catch((e) => (logErr("semantic", e), [] as string[])),
	]);
	const merged = rrfMerge([keyword, semantic]);
	if (merged.length === 0) return respond({ results: [] }, 200, origin, true);

	let rows: UnitRow[];
	try {
		const placeholders = merged.map(() => "?").join(",");
		const res = await env.DESK_DB.prepare(
			`SELECT unit_id, text_hash, locator, document_label, url, text FROM units WHERE unit_id IN (${placeholders})`,
		)
			.bind(...merged)
			.all<UnitRow>();
		rows = res.results;
	} catch (e) {
		logErr("hydrate", e);
		return respond({ results: [] }, 200, origin, false);
	}
	const byId = new Map(rows.map((r) => [r.unit_id, r]));
	const ranked = merged.map((id) => byId.get(id)).filter((r): r is UnitRow => !!r);
	const out = dedupeByHash(ranked)
		.slice(0, RESULT_SIZE)
		.map((r) => ({
			unit_id: r.unit_id,
			locator: r.locator,
			document_label: r.document_label,
			url: r.url,
			snippet: r.text.slice(0, SNIPPET_CHARS),
		}));
	return respond({ results: out }, 200, origin, true);
}
