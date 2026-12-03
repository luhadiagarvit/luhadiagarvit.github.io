// Display helpers for the desk pages: human labels, redline layout, placeholders.
// Presentation only; they never change the data or the quoted text.
import { getUnit, getUnits } from "./data";
import { formatDate } from "./dates";
import type { DiffOp, PairChange, Provision, Unit } from "./types";

const KIND_WORD: Record<string, string> = { art: "Article", anx: "Annex", rct: "Recital" };

/** "art-113" -> "Article 113", "anx-i" -> "Annex I", "rct-47" -> "Recital 47". Other keys come back as given. */
export function provisionLabel(key: string): string {
	const m = /^(art|anx|rct)-([0-9a-z]+)$/.exec(key);
	const kind = m?.[1];
	const num = m?.[2];
	if (!kind || !num) return key;
	return `${KIND_WORD[kind] ?? kind} ${kind === "anx" ? num.toUpperCase() : num}`;
}

/**
 * A provision's own heading, or "" if it has none. Articles carry it in `title`; for annexes
 * `title` is the raw key, so the heading comes from the annex's heading unit (newest version first).
 */
export function provisionTitle(p: Provision): string {
	if (p.title && p.title !== p.key) return p.title;
	if (!p.key.startsWith("anx-")) return "";
	for (const ids of Object.values(p.versions).reverse()) {
		for (const id of ids) {
			const u = getUnit(id);
			if (u?.kind === "annex" && u.text.trim() && !isPlaceholder(u.text)) return u.text;
		}
	}
	return "";
}

/** "Article 113 — Entry into force and application", or just "Annex XIV" when there is no heading. */
export function provisionHeading(p: Provision): string {
	const title = provisionTitle(p);
	return title ? `${provisionLabel(p.key)} — ${title}` : provisionLabel(p.key);
}

/** "AI Act, as adopted" on the AI Act line -> "As adopted". Labels without the line prefix are kept whole. */
export function shortDocLabel(label: string, lineTitle: string): string {
	const prefix = `${lineTitle}, `;
	if (!label.startsWith(prefix) || label.length === prefix.length) return label;
	const rest = label.slice(prefix.length);
	return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** The document date, unless the label already says it ("as amended (consolidated 27 July 2026)"). */
export function docDateNote(label: string, isoDate: string): string {
	const d = formatDate(isoDate);
	return label.includes(d) ? "" : d;
}

/** "2026-11-24T03:39:23Z" -> "24 November 2026, 03:39 UTC". */
export function formatTimestamp(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso;
	const pad = (n: number) => String(n).padStart(2, "0");
	const day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
	return `${formatDate(day)}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** Consolidated texts mark a deleted passage with a row of dashes ("-----"). */
export const DELETED_LABEL = "Deleted in this version.";
export const isPlaceholder = (text: string): boolean =>
	text.trim().length > 0 && /^[\s\-\u2010-\u2015]+$/.test(text);

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/**
 * True when a modified pair changes so much that word-by-word marks get hard to read:
 * with D, I, E the word counts of del, ins and eq ops, (D + I) / (D + I + 2E) > 0.4.
 */
export function isHeavyChange(ops: DiffOp[]): boolean {
	let d = 0;
	let i = 0;
	let e = 0;
	for (const [kind, text] of ops) {
		const n = words(text);
		if (kind === "del") d += n;
		else if (kind === "ins") i += n;
		else e += n;
	}
	const total = d + i + 2 * e;
	return total > 0 && (d + i) / total > 0.4;
}

/**
 * How deep a point sits under its paragraph, from the clause key, for indentation:
 * art-5/1/a -> 1, art-113/s3/c/i -> 2, art-1/i4/b/14b -> 3. Paragraphs and headings are 0.
 */
export function pointDepth(u: Unit): number {
	if (u.kind !== "point" && u.kind !== "instruction") return 0;
	const segs = u.key.split("/").slice(1);
	let i = 0;
	if (/^(\d+[a-z]*|s\d+)$/.test(segs[i] ?? "")) i++;
	if (/^s\d+$/.test(segs[i] ?? "")) i++;
	return Math.min(3, Math.max(0, segs.length - i));
}

/**
 * A comparison's pairs in the newer document's reading order (each to-unit's `order`), so points
 * sit under their parent. A pair with no to-unit (a deletion) stays right after the pair that
 * preceded it in the engine's order; deletions before any such pair stay first.
 */
export function orderPairs(pairs: PairChange[]): PairChange[] {
	const lead: PairChange[] = [];
	const groups: { order: number; seq: number; items: PairChange[] }[] = [];
	pairs.forEach((p, seq) => {
		const to = p.to_unit ? getUnit(p.to_unit) : undefined;
		const last = groups[groups.length - 1];
		if (to) groups.push({ order: to.order, seq, items: [p] });
		else if (last) last.items.push(p);
		else lead.push(p);
	});
	groups.sort((a, b) => a.order - b.order || a.seq - b.seq);
	return [...lead, ...groups.flatMap((g) => g.items)];
}

export interface PairRun {
	fold: boolean;
	pairs: PairChange[];
}

/**
 * Splits a comparison so long stretches of unchanged text can fold away. The pair on each side
 * of a change stays visible as context; only runs of `minFold` or more unchanged pairs fold.
 */
export function foldRuns(pairs: PairChange[], context = 1, minFold = 4): PairRun[] {
	const keep = pairs.map(() => false);
	pairs.forEach((p, i) => {
		if (p.status === "unchanged") return;
		for (let j = Math.max(0, i - context); j <= Math.min(pairs.length - 1, i + context); j++) keep[j] = true;
	});
	const out: PairRun[] = [];
	let run: PairChange[] = [];
	const flush = () => {
		if (run.length > 0) out.push({ fold: run.length >= minFold, pairs: run });
		run = [];
	};
	pairs.forEach((p, i) => {
		if (keep[i]) {
			flush();
			out.push({ fold: false, pairs: [p] });
		} else run.push(p);
	});
	flush();
	return out;
}

/** Heading class for a heading level, so sizes step down h1 > h2 > h3 > h4. */
export const headingClass = (level: number): string => `desk-h${Math.min(Math.max(level, 1), 5)}`;

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/**
 * "Art. 113, subpara. 3, point (a)" -> "Art. 113, third paragraph, point (a)", as the law says it.
 * An article with one paragraph is just "Art. 3, point (4)".
 */
export function lawLocator(unit: Pick<Unit, "locator" | "key" | "document_id">): string {
	return unit.locator.replace(/^(Art\. [^,]+), subpara\. (\d+)/, (all, art: string, n: string) => {
		const base = unit.key.slice(0, unit.key.lastIndexOf(`/s${n}`));
		const only = !getUnits(unit.document_id).some((u) => u.key === `${base}/s2`);
		const inNumbered = art.includes("(");
		if (n === "1" && only) return art;
		const word = ORDINALS[Number(n) - 1];
		return word ? `${art}, ${word} ${inNumbered ? "subparagraph" : "paragraph"}` : all;
	});
}
