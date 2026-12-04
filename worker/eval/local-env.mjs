// A local stand-in for the Worker's D1 binding: real SQLite with the engine's tables. Used by the
// tests and by the question test set.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = [
	"CREATE TABLE units (unit_id TEXT PRIMARY KEY, document_id TEXT NOT NULL, document_label TEXT NOT NULL, document_date TEXT NOT NULL, line_id TEXT NOT NULL, key TEXT NOT NULL, locator TEXT NOT NULL, url TEXT NOT NULL, text TEXT NOT NULL, text_hash TEXT NOT NULL)",
	"CREATE TABLE document_digests (document_id TEXT PRIMARY KEY, digest TEXT NOT NULL)",
];

/** A D1-shaped wrapper over in-memory SQLite. */
export function localD1(documents) {
	const db = new DatabaseSync(":memory:");
	for (const sql of SCHEMA) db.exec(sql);
	const unit = db.prepare("INSERT INTO units VALUES (?,?,?,?,?,?,?,?,?,?)");
	for (const d of documents) {
		db.prepare("INSERT INTO document_digests VALUES (?, 'x')").run(d.id);
		for (const u of d.units) {
			unit.run(u.id, d.id, d.label, d.date, d.line, u.key, u.locator, `/desk/${d.line}/${u.key.split("/")[0]}/#u-${u.id}`, u.text, "");
		}
	}
	const prepare = (sql, args = []) => ({
		bind: (...next) => prepare(sql, next),
		all: async () => ({ results: db.prepare(sql).all(...args) }),
		first: async () => db.prepare(sql).get(...args) ?? null,
	});
	return { prepare: (sql) => prepare(sql), batch: async (list) => Promise.all(list.map((s) => s.all())) };
}

/** Every parsed document on the site, as `localD1` wants it. */
export function siteDocuments(root) {
	const corpus = JSON.parse(readFileSync(`${root}/corpus.json`, "utf8"));
	return corpus.documents
		.filter((d) => d.parsed)
		.map((d) => ({ ...d, units: JSON.parse(readFileSync(`${root}/units/${d.id}.json`, "utf8")).units }));
}

/** The keys of the current text of the AI Act: the latest 02024R1689-* document on the site. */
export function currentKeys() {
	const root = new URL("../../src/data/desk", import.meta.url).pathname;
	const now = siteDocuments(root)
		.filter((d) => d.id.startsWith("02024R1689-"))
		.sort((x, y) => x.id.localeCompare(y.id))
		.at(-1);
	return new Set(now.units.map((u) => u.key));
}

/** Every question set in this folder: { file, questions }. */
export function questionSets() {
	const dir = new URL("./", import.meta.url);
	return readdirSync(dir)
		.filter((f) => /^questions.*\.json$/.test(f))
		.map((file) => ({ file, questions: JSON.parse(readFileSync(new URL(file, dir), "utf8")) }));
}
