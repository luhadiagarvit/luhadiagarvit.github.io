import { createHash } from "node:crypto";
import { documentById, getProvisions, getUnits, newestParsedDocument, unitHref } from "./data";
import { formatDate } from "./dates";
import { lawLocator } from "./display";
import type { Unit } from "./types";

// Short answers on the overview. They were drafted by a model and checked against the clauses in a
// separate AI review; the pages say so. Each clause is pinned by a hash of its text: if the law under
// an answer changes, that answer disappears from the page until someone checks it again.

const LINE = "ai-act";
const ADOPTED = "32024R1689";

/** A clause of the AI Act by key, in the newest text or the adopted one, with its expected text. */
function clause(key: string, hash: string, adopted = false): Unit {
	const doc = adopted ? ADOPTED : newestParsedDocument(LINE)?.id;
	const unit = doc ? getUnits(doc).find((u) => u.key === key) : undefined;
	if (!unit) throw new Error(`no clause ${key} in ${doc}`);
	const now = createHash("sha256").update(unit.text).digest("hex").slice(0, 12);
	if (now !== hash) throw new Error(`${unit.locator} (${unit.document_id}) changed: ${now}`);
	return unit;
}

export interface Quote {
	label: string;
	unit: Unit;
	/** How the law itself names the passage. */
	name: string;
	href: string;
	source: string;
}

function quote(key: string, label: string, hash: string, opts: { adopted?: boolean; name?: string } = {}): Quote {
	const unit = clause(key, hash, opts.adopted);
	return {
		label,
		unit,
		name: opts.name ?? lawLocator(unit),
		href: unitHref(unit, LINE),
		source: documentById(unit.document_id)?.label ?? "",
	};
}

export interface Answer {
	id: string;
	question: string;
	/** The short answer first, then the fine print, one point per line. */
	answer: string[];
	quotes: Quote[];
	more: { href: string; text: string };
}

const DATE = /\b\d{1,2} [A-Z][a-z]+ \d{4}\b/g;

/** Run one entry; on any mismatch leave it out and say so in the build log. */
function orSkip<T>(what: string, make: () => T): T[] {
	try {
		return [make()];
	} catch (e) {
		console.warn(`[desk guide] left out "${what}": ${e instanceof Error ? e.message : e}`);
		return [];
	}
}

/** Articles and annexes of the AI Act: how many there were in 2024, and what the newest text did. */
export function countParts(): { total: number; changed: number; added: number } {
	const newest = newestParsedDocument(LINE)?.id ?? "";
	const parts = (doc: string) =>
		new Set(getUnits(doc).map((u) => u.provision).filter((k) => !k.startsWith("rct-")));
	const before = parts(ADOPTED);
	const now = parts(newest);
	let changed = 0;
	for (const p of getProvisions(LINE)) {
		const c = p.comparisons.find((x) => x.to_doc === newest);
		if (before.has(p.key) && now.has(p.key) && c?.pairs.some((x) => x.status !== "unchanged")) changed++;
	}
	return { total: before.size, changed, added: [...now].filter((k) => !before.has(k)).length };
}

function answer(a: Answer): Answer {
	for (const d of a.answer.join(" ").match(DATE) ?? []) {
		if (!a.quotes.some((q) => q.unit.text.includes(d))) throw new Error(`no quote has the date ${d}`);
	}
	return a;
}

export function getAnswers(): Answer[] {
	const n = countParts();
	return [
		...orSkip("When do the main rules for high-risk AI start?", () =>
			answer({
				id: "high-risk",
				question: "When do the main rules for high-risk AI start?",
				answer: [
					"On 2 December 2027 or 2 August 2028, depending on the type of AI.",
					"2 December 2027 for the uses listed in Annex III, such as hiring and school admissions, unless the AI poses no significant risk and does not profile people.",
					"2 August 2028 for AI that is a product under the laws in Annex I, or a safety part of one, if that product needs an outside safety check.",
					"The 2026 changes pushed both dates back.",
					"Exception: most of the Act does not apply directly to high-risk AI in Section B products, such as cars and trains.",
					"High-risk AI already on the market or in use before its date is covered only if its design changes significantly. If it is meant for public authorities, it must comply by 2 August 2030 in any case.",
				],
				quotes: [
					quote("art-113/s2", "Before: the general date, which covered Annex III", "d84de11a0849", { adopted: true }),
					quote("art-113/s3/c", "Before: products", "5a9bdf932ef6", { adopted: true }),
					quote("art-113/s3/c", "Now", "f4df3a331ff3"),
					quote("art-113/s3/c/i", "Now: Annex III uses", "2d54280e9ba1"),
					quote("art-113/s3/c/ii", "Now: products", "dcc3f393617f"),
					quote("anx-iii/s4/a", "Example: school admissions", "f43790a61f68", { name: "Annex III, point 3(a)" }),
					quote("anx-iii/s5/a", "Example: hiring", "280f9c98d947", { name: "Annex III, point 4(a)" }),
					quote("art-6/3", "No significant risk", "2ed704e94fbd"),
					quote("art-6/3/s3", "Profiling people", "83978dfb9d62"),
					quote("art-6/1/a", "Products, part one", "25c2f6520bdf"),
					quote("art-6/1/b", "Products, part two", "a0b233e3cba1"),
					quote("art-2/2", "Section B of Annex I", "fe22385adfcc"),
					quote("art-111/2", "Already on the market or in use", "61667f08d39c"),
				],
				more: { href: "/desk/ai-act/art-113/", text: "See every change to Article 113" },
			}),
		),
		...orSkip("Which bans started on 2 December 2026?", () =>
			answer({
				id: "new-bans",
				question: "Which bans started on 2 December 2026?",
				answer: [
					"Two: AI-made intimate images without consent, and AI-made child sexual abuse material.",
					"Using AI, outside purely private use, to make realistic fake images, video or audio of an identifiable person’s intimate parts or sexual acts without their explicit consent.",
					"Using AI, outside purely private use, to make child sexual abuse material.",
					"Putting an AI system on the EU market or into use, even for free, in two cases: making this material is its purpose, or it can be expected to make it without major technical changes and lacks adequate safeguards.",
					"Exceptions: for intimate images, edits that do not show more of the intimate parts or change the sexual acts shown; for child abuse material, a “without right” defence in national law.",
					"Purely private use is left to other laws, such as criminal law.",
				],
				quotes: [
					quote("art-113/s3/a", "Start date", "567b7843370e"),
					quote("art-5/1/ba", "First ban", "7d98ebeb79cb"),
					quote("art-5/1/bb", "Second ban", "2c34589d7362"),
					quote("art-5/1a/a", "Offering: only banned where", "9ca76afb7338"),
					quote("art-5/1a/a/i", "Offering, case one", "68fc4912bc6e"),
					quote("art-5/1a/a/ii", "Offering, case two", "f5f0d5aac49e"),
					quote("art-5/1a/b", "Using", "29cfa48c4d7c"),
					quote("art-5/1b", "Edits (intimate images only)", "8ac25bc722f3"),
					quote("art-2/10", "Private use", "abaa419b5efb"),
				],
				more: { href: "/desk/ai-act/art-5/", text: "Read all of Article 5" },
			}),
		),
		...orSkip("Does AI-made content have to be marked?", () =>
			answer({
				id: "labels",
				question: "Does AI-made content have to be marked?",
				answer: [
					"Yes, with some exceptions.",
					"The provider of the AI must mark the output so that machines can detect it as AI-made.",
					"Those who use AI, beyond purely private use, to make a deepfake must say it is AI-made.",
					"So must those who publish AI-written text to inform the public on matters of public interest, unless a person reviewed it and someone takes editorial responsibility.",
					"Providers whose systems were on the market before 2 August 2026 had until 2 December 2026 to mark their output.",
				],
				quotes: [
					quote("art-50/2", "Marking", "8696851c0781"),
					quote("art-50/4", "Deepfakes", "b69cd8cddcc1"),
					quote("art-50/4/s2", "AI-written text", "514cab264b5f"),
					quote("art-111/4", "The deadline", "dff26af8b44e"),
					quote("art-2/10", "Private use", "abaa419b5efb"),
				],
				more: { href: "/desk/ai-act/art-50/", text: "Read all of Article 50" },
			}),
		),
		...orSkip("Must organisations help their staff understand AI?", () =>
			answer({
				id: "literacy",
				question: "Must organisations help their staff understand AI?",
				answer: [
					"Yes, if they provide or use AI systems. The wording changed in 2026.",
					"Before: take measures “to ensure, to their best extent, a sufficient level of AI literacy”.",
					"Now: take measures “to support the development of AI literacy”, with no specific level to guarantee for any person.",
				],
				quotes: [
					quote("art-4/s1", "Before", "a000da620ed8", { adopted: true }),
					quote("art-4/1", "Now", "0f46d9de54ad"),
				],
				more: { href: "/desk/ai-act/art-4/", text: "See every change to Article 4" },
			}),
		),
		{
			id: "how-much",
			question: "How much of the law changed in 2026?",
			answer: [`${n.changed} of the ${n.total} articles and annexes changed, and ${n.added} new ones were added.`],
			quotes: [],
			more: { href: "/desk/ai-act/", text: "See the full list" },
		},
	];
}

export interface Milestone {
	iso: string;
	date: string;
	items: { text: string; unit: Unit; href: string }[];
}

/** The main dates, in order. Each is checked against its clause. */
export function getMilestones(): Milestone[] {
	const rows: [string, string, string, string][] = [
		["2025-02-02", "The first bans start. So does the AI literacy duty (reworded in 2026).", "art-113/s3/a", "567b7843370e"],
		["2025-08-02", "Rules for general-purpose AI models, oversight bodies and most penalties start.", "art-113/s3/b", "ddb09e8f07b0"],
		["2026-07-27", "Changes to other EU laws start (Articles 102 to 110).", "art-113/s3/d", "62485b22f9b8"],
		["2026-08-02", "Everything without its own date starts.", "art-113/s2", "d84de11a0849"],
		["2026-12-02", "Two more bans start: AI-made intimate images without consent, and AI-made child sexual abuse material.", "art-113/s3/a", "567b7843370e"],
		["2026-12-02", "Deadline for providers of older AI systems to mark their output.", "art-111/4", "dff26af8b44e"],
		["2027-08-02", "Deadline for every EU country to have, alone or shared, an AI “regulatory sandbox”: a supervised place to test new AI.", "art-57/1", "c2f85b127c34"],
		["2027-12-02", "Main rules for high-risk uses start (Annex III).", "art-113/s3/c/i", "2d54280e9ba1"],
		["2028-08-02", "Main rules for high-risk AI in products start (Annex I).", "art-113/s3/c/ii", "dcc3f393617f"],
	];
	const out: Milestone[] = [];
	for (const [iso, text, key, hash] of rows) {
		const found = orSkip(text, () => {
			const unit = clause(key, hash);
			if (!unit.text.includes(formatDate(iso))) throw new Error(`no ${formatDate(iso)} in ${unit.locator}`);
			return { text, unit, href: unitHref(unit, LINE) };
		});
		const item = found[0];
		if (!item) continue;
		const last = out[out.length - 1];
		if (last?.iso === iso) last.items.push(item);
		else out.push({ iso, date: formatDate(iso), items: [item] });
	}
	return out;
}
