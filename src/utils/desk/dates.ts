import { getProvisions } from "./data";
import type { DateRecord, DiffOp } from "./types";

const MONTHS = [
	"January", "February", "March", "April", "May", "June", "July",
	"August", "September", "October", "November", "December",
];

/** "2027-12-02" -> "2 December 2027". */
export function formatDate(iso: string): string {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (!m) return iso;
	return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

export type Status = DateRecord["status"];
export const STATUS_ORDER: Status[] = ["changed", "added", "removed", "unchanged"];
export const STATUS_LABEL: Record<Status, string> = {
	changed: "Changed",
	added: "Added",
	removed: "Removed",
	unchanged: "Unchanged",
};

/**
 * Parent clause key. Sub-points (a key with four or more segments, e.g.
 * art-113/s3/c/i) group under their point (art-113/s3/c); every other key is its own group.
 */
export function parentKey(key: string): string {
	const parts = key.split("/");
	return parts.length >= 4 ? parts.slice(0, 3).join("/") : key;
}

export interface DateBlock {
	key: string;
	heading: string;
	status: Status;
	earliest: string;
	records: DateRecord[];
}

const rank = (s: Status) => STATUS_ORDER.indexOf(s);
const locatorOf = (r: DateRecord) => (r.after ?? r.before)?.locator ?? r.clause_key;

export function groupDates(records: DateRecord[]): Record<Status, DateBlock[]> {
	const byKey = new Map<string, DateRecord[]>();
	for (const r of records) {
		const k = `${r.line}:${parentKey(r.clause_key)}`;
		const list = byKey.get(k);
		if (list) list.push(r);
		else byKey.set(k, [r]);
	}
	const out: Record<Status, DateBlock[]> = { changed: [], added: [], removed: [], unchanged: [] };
	for (const [k, recs] of byKey) {
		recs.sort((a, b) => (a.clause_key < b.clause_key ? -1 : 1));
		const parent = recs.find((r) => r.clause_key === parentKey(r.clause_key)) ?? recs[0];
		if (!parent) continue;
		const status = recs.reduce<Status>((s, r) => (rank(r.status) < rank(s) ? r.status : s), "unchanged");
		const dates = recs.flatMap((r) => [...r.dates_before, ...r.dates_after]).sort();
		out[status].push({
			key: k,
			heading: locatorOf(parent),
			status,
			earliest: dates[0] ?? "9999-12-31",
			records: recs,
		});
	}
	for (const s of STATUS_ORDER) {
		out[s].sort((a, b) =>
			a.earliest === b.earliest ? (a.key < b.key ? -1 : 1) : a.earliest < b.earliest ? -1 : 1,
		);
	}
	return out;
}

const pairIndex = new Map<string, Map<string, DiffOp[]>>();

/** Engine comparison ops for a before/after unit pair, if the engine compared them. */
export function opsFor(line: string, from: string, to: string): DiffOp[] | undefined {
	let idx = pairIndex.get(line);
	if (!idx) {
		idx = new Map();
		for (const p of getProvisions(line))
			for (const c of p.comparisons)
				for (const pr of c.pairs)
					if (pr.from_unit && pr.to_unit) idx.set(`${pr.from_unit}>${pr.to_unit}`, pr.ops);
		pairIndex.set(line, idx);
	}
	return idx.get(`${from}>${to}`);
}
