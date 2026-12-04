import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type {
	AmendmentLink,
	Corpus,
	Correction,
	DateRecord,
	DeskDocument,
	Digest,
	Edge,
	Manifest,
	Provision,
	Unit,
	UnitsFile,
} from "./types";
import { hideSeparators, hideSeparatorsInDigestItems, isSeparator } from "./separator";

const ROOT = resolve("./src/data/desk");

const cache = new Map<string, unknown>();

function load<T>(rel: string): T {
	if (cache.has(rel)) return cache.get(rel) as T;
	const data = JSON.parse(readFileSync(resolve(ROOT, rel), "utf8")) as { schema?: number };
	if (data.schema !== 1) throw new Error(`desk data schema mismatch: ${rel}`);
	cache.set(rel, data);
	return data as T;
}

function jsonIn(dir: string): string[] {
	const p = resolve(ROOT, dir);
	if (!existsSync(p)) return [];
	return readdirSync(p)
		.filter((f) => f.endsWith(".json"))
		.sort()
		.map((f) => `${dir}/${f}`);
}

let unitIndex: Map<string, Unit> | null = null;

export const getCorpus = (): Corpus => load<Corpus>("corpus.json");

export const getUnits = (docId: string): Unit[] => {
	const rel = `units/${docId}.json`;
	if (!existsSync(resolve(ROOT, rel))) return [];
	return load<UnitsFile>(rel).units.filter((u) => !isSeparator(u.text));
};

export function getUnit(id: string): Unit | undefined {
	if (!unitIndex) {
		unitIndex = new Map();
		for (const rel of jsonIn("units")) {
			for (const u of load<UnitsFile>(rel).units) unitIndex.set(u.id, u); // raw: separators included
		}
	}
	return unitIndex.get(id);
}

// Separator lines (see separator.ts) are layout. They are left out of every provision's versions
// and comparisons here, so no page, feed or count sees them. The data files are not changed.
const rawText = (id: string): string | undefined => getUnit(id)?.text;

const shownProvisions = new Map<string, Provision[]>();

export const getProvisions = (lineId: string): Provision[] => {
	const rel = `provisions/${lineId}.json`;
	if (!existsSync(resolve(ROOT, rel))) return [];
	let out = shownProvisions.get(lineId);
	if (!out) {
		out = load<{ provisions: Provision[] }>(rel).provisions.map((p) => hideSeparators(p, rawText));
		shownProvisions.set(lineId, out);
	}
	return out;
};

export const getLinks = (): AmendmentLink[] => load<{ links: AmendmentLink[] }>("links.json").links;

export const getEdges = (): Edge[] => load<{ edges: Edge[] }>("edges.json").edges;

export const getDates = (): DateRecord[] =>
	load<{ records: DateRecord[] }>("dates.json").records;

/**
 * Digests whose AI summary has been reviewed against the law, by id. The engine marks a summary
 * "ok" when it passes the automatic checks; that is not enough to publish it.
 */
const REVIEWED_SUMMARIES: string[] = [];

export const getDigests = (): Digest[] =>
	jsonIn("digests")
		.map((rel) => load<Digest>(rel))
		.map((d) => ({ ...d, items: hideSeparatorsInDigestItems(d.items, rawText) }))
		.map((d) =>
			d.prose.status === "ok" && !REVIEWED_SUMMARIES.includes(d.id)
				? { ...d, prose: { ...d.prose, status: "skipped" as const, sentences: [], withheld: {} } }
				: d,
		)
		.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));

export const getManifest = (): Manifest => load<Manifest>("manifest.json");

export const getCorrections = (): Correction[] => {
	if (!existsSync(resolve(ROOT, "corrections.json"))) return [];
	return load<{ entries: Correction[] }>("corrections.json").entries;
};

let provIndex: Map<string, { line: string; provision: string }> | null = null;

/** Which provision page (line + key) renders a unit, per provisions/*.json `versions`. */
export function provisionOfUnit(id: string): { line: string; provision: string } | undefined {
	if (!provIndex) {
		provIndex = new Map();
		for (const rel of jsonIn("provisions")) {
			const f = load<{ line: string; provisions: Provision[] }>(rel);
			for (const p of f.provisions) {
				for (const ids of Object.values(p.versions)) {
					for (const uid of ids) {
						if (!provIndex.has(uid)) provIndex.set(uid, { line: f.line, provision: p.key });
					}
				}
			}
		}
	}
	return provIndex.get(id);
}

/** The provision page URL. Every desk link to a provision or unit goes through this. */
export const provisionHref = (lineId: string, key: string): string => `/desk/${lineId}/${key}/`;

// The unit's own `provision` key can differ from the page that lists it (renumbering),
// so link to the attached provision. If the index names a different line than `lineId`,
// the index wins (it matches the engine's search index URLs).
export const unitHref = (u: Unit, lineId: string): string => {
	const hit = provisionOfUnit(u.id);
	const line = hit?.line ?? lineId;
	const prov = hit?.provision ?? u.provision;
	return `${provisionHref(line, prov)}#u-${u.id}`;
};

const provByKey = new Map<string, Map<string, Provision>>();

/** A line's provision by key, if it exists. */
export function provisionByKey(lineId: string, key: string): Provision | undefined {
	let idx = provByKey.get(lineId);
	if (!idx) {
		idx = new Map(getProvisions(lineId).map((p) => [p.key, p]));
		provByKey.set(lineId, idx);
	}
	return idx.get(key);
}

let edgeIndex: Map<string, Edge[]> | null = null;

export function edgesOfUnit(id: string): Edge[] {
	if (!edgeIndex) {
		edgeIndex = new Map();
		for (const e of getEdges()) {
			for (const uid of new Set([e.from_unit, e.to_unit])) {
				const list = edgeIndex.get(uid);
				if (list) list.push(e);
				else edgeIndex.set(uid, [e]);
			}
		}
	}
	return edgeIndex.get(id) ?? [];
}

/**
 * The newest parsed document of a line: the last document in the line's corpus order with
 * `parsed: true`. Pages that compare "now" against earlier texts use this as the target.
 */
export function newestParsedDocument(lineId: string): DeskDocument | undefined {
	const corpus = getCorpus();
	const line = corpus.lines.find((l) => l.id === lineId);
	if (!line) return undefined;
	for (const id of [...line.documents].reverse()) {
		const d = corpus.documents.find((x) => x.id === id);
		if (d?.parsed) return d;
	}
	return undefined;
}

let docIndex: Map<string, DeskDocument> | null = null;

export function documentById(id: string): DeskDocument | undefined {
	if (!docIndex) docIndex = new Map(getCorpus().documents.map((d) => [d.id, d]));
	return docIndex.get(id);
}
