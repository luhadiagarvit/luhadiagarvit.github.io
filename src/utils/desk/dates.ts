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

/** Group key for a record: the top-most ancestor clause key that also has a record in the same line, else its own key. */
export function groupKeyOf(key: string, present: Set<string>): string {
	const parts = key.split("/");
	let top = key;
	for (let n = parts.length - 1; n >= 1; n--) {
		const anc = parts.slice(0, n).join("/");
		if (present.has(anc)) top = anc;
	}
	return top;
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
	const presentByLine = new Map<string, Set<string>>();
	for (const r of records) {
		const set = presentByLine.get(r.line) ?? new Set<string>();
		set.add(r.clause_key);
		presentByLine.set(r.line, set);
	}
	const order = new Map(records.map((r, i) => [r, i]));
	const depth = (r: DateRecord) => r.clause_key.split("/").length;
	const byKey = new Map<string, DateRecord[]>();
	for (const r of records) {
		const k = `${r.line}:${groupKeyOf(r.clause_key, presentByLine.get(r.line)!)}`;
		const list = byKey.get(k);
		if (list) list.push(r);
		else byKey.set(k, [r]);
	}
	const out: Record<Status, DateBlock[]> = { changed: [], added: [], removed: [], unchanged: [] };
	for (const [k, recs] of byKey) {
		recs.sort((a, b) => depth(a) - depth(b) || order.get(a)! - order.get(b)!);
		const parent = recs[0];
		if (!parent) continue;
		// A block whose records moved in different ways (a date removed from a clause and
		// added to its new sub-points) is one moved date, so it files under "changed".
		const moves = new Set(recs.map((r) => r.status).filter((s) => s !== "unchanged"));
		const status: Status =
			moves.size > 1 ? "changed" : recs.reduce<Status>((s, r) => (rank(r.status) < rank(s) ? r.status : s), "unchanged");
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
