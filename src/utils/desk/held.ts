// "What lasted": the newest text of a provision, word by word, with the oldest version since which
// each word has stood unchanged. It follows the published pairs back one comparison at a time, and
// a clause with no older twin through the note the engine gave it (`from_hint`), and uses no other diff. One difference from the Changes view: a word that only gained or lost
// punctuation keeps its age.
// No runtime imports: the tests run this file directly under Node.
import type { DiffOp, Provision } from "./types";

const isLetter = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
const letterIndexes = (s: string) => Array.from({ length: s.length }, (_, i) => i).filter((i) => isLetter(s[i]));

/**
 * For each character of the newer text, its index in the older text, or -1 if it was added. The
 * engine replaces whole words, so "service" becoming "service," arrives as a deletion and an
 * insertion; when a run of changes keeps the same letters and digits in the same order, those
 * letters keep their place in the older text.
 */
export function charOrigins(ops: DiffOp[]): number[] {
	const out: number[] = [];
	let old = 0;
	for (let i = 0; i < ops.length; ) {
		const [kind, text] = ops[i] ?? ["eq", ""];
		if (kind === "eq") {
			for (let j = 0; j < text.length; j++) out.push(old + j);
			old += text.length;
			i++;
			continue;
		}
		let gone = "";
		let added = "";
		for (; i < ops.length && ops[i]?.[0] !== "eq"; i++) {
			const [k, t] = ops[i] ?? ["eq", ""];
			if (k === "del") gone += t;
			else added += t;
		}
		const from = letterIndexes(gone);
		const same = from.map((j) => gone[j]).join("") === letterIndexes(added).map((j) => added[j]).join("");
		let next = 0;
		for (let j = 0; j < added.length; j++) out.push(same && isLetter(added[j]) ? old + (from[next++] ?? 0) : -1);
		old += gone.length;
	}
	return out;
}

/** A stretch of text whose words all date from the same version (an index into the version list). */
export interface HeldRun {
	text: string;
	since: number;
}

/**
 * Groups the per-character versions into runs. A word is as new as its newest letter or digit, so
 * punctuation that changed around it (see charOrigins) does not make it look new. A space goes with
 * the newer word beside it, so the shading of older words stops at their last letter.
 */
export function toRuns(text: string, since: number[]): HeldRun[] {
	const tokens = Array.from(text.matchAll(/\s+|\S+/g), (m) => {
		const start = m.index;
		const chars = Array.from({ length: m[0].length }, (_, i) => start + i);
		const letters = chars.filter((i) => isLetter(text[i]));
		return { text: m[0], space: /^\s/.test(m[0]), level: Math.max(...(letters.length ? letters : chars).map((i) => since[i] ?? 0)) };
	});
	tokens.forEach((t, i) => {
		if (!t.space) return;
		const sides = [tokens[i - 1], tokens[i + 1]].filter((s) => s !== undefined);
		if (sides.length) t.level = Math.max(...sides.map((s) => s.level));
	});
	const runs: HeldRun[] = [];
	for (const t of tokens) {
		const last = runs[runs.length - 1];
		if (last && last.since === t.level) last.text += t.text;
		else runs.push({ text: t.text, since: t.level });
	}
	return runs;
}

/**
 * The units of the newest version (the last of `versions`, which lists the documents that have text
 * for this provision, oldest first), each split into runs. A word held since `versions[0]` has
 * `since` 0. Throws on data it cannot trust (a change that does not rebuild its two texts, a unit
 * with no pair, a step that does not go back in time), since the shading would then be wrong.
 */
export function heldUnits(
	provision: Provision,
	versions: string[],
	textOf: (id: string) => string,
): { id: string; runs: HeldRun[] }[] {
	const last = versions.length - 1;
	const into = new Map(provision.comparisons.map((c) => [c.to_doc, c]));
	return (provision.versions[versions[last] ?? ""] ?? []).map((id) => {
		const text = textOf(id);
		const since = new Array<number>(text.length).fill(last);
		// Where each character of the newest text sits in the unit reached so far; -1 once broken.
		const at = Array.from({ length: text.length }, (_, i) => i);
		let doc = versions[last] ?? "";
		let unit = id;
		let here = last;
		for (;;) {
			const step = into.get(doc);
			if (!step) break;
			const pair = step.pairs.find((p) => p.to_unit === unit);
			if (!pair) throw new Error(`What lasted: no pair leads to ${unit} in ${provision.key}`);
			// A clause split off another has no older twin; its note says which clause held most of its words.
			const hint = pair.from_unit ? undefined : pair.from_hint;
			const from = pair.from_unit ?? hint?.unit;
			if (!from) break;
			const ops = hint ? hint.ops : pair.ops;
			const side = (drop: "del" | "ins") => ops.filter(([k]) => k !== drop).map(([, t]) => t).join("");
			if (side("del") !== textOf(unit) || side("ins") !== textOf(from))
				throw new Error(`What lasted: the published change from ${from} to ${unit} does not rebuild its texts`);
			const k = versions.indexOf(step.from_doc);
			if (k < 0) throw new Error(`What lasted: ${from} is in ${step.from_doc}, which is not a version of ${provision.key}`);
			if (k >= here) throw new Error(`What lasted: ${step.from_doc} is not older than ${doc} in ${provision.key}`);
			if (hint && !(provision.versions[step.from_doc] ?? []).includes(from))
				throw new Error(`What lasted: ${from} is not in ${step.from_doc} for ${provision.key}`);
			const origin = charOrigins(ops);
			let alive = false;
			at.forEach((pos, i) => {
				if (pos < 0) return;
				at[i] = origin[pos] ?? -1;
				if (at[i] >= 0) {
					since[i] = k;
					alive = true;
				}
			});
			if (!alive) break;
			doc = step.from_doc;
			unit = from;
			here = k;
		}
		return { id, runs: toRuns(text, since) };
	});
}

/** How strongly to shade a word: 0 if new in the newest of `total` versions, 1 if in all of them. */
export const heldShade = (since: number, total: number): number =>
	Math.round(((total - 1 - since) / (total - 1)) * 100) / 100;

/** Names for the key and for screen readers: years, or the date as `format` writes it when two versions share a year. */
export function heldNames(dates: string[], format: (iso: string) => string): string[] {
	const years = dates.map((d) => d.slice(0, 4));
	return dates.map((d, i) => {
		const year = years[i] ?? "";
		const newest = i === dates.length - 1;
		if (years.indexOf(year) === years.lastIndexOf(year)) return `${newest ? "new in" : "since"} ${year}`;
		return `${newest ? "new on" : "since"} ${format(d)}`;
	});
}
