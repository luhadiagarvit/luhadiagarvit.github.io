import { documentById, getProvisions, getUnits, newestParsedDocument, unitHref } from "./data";
import { formatDate } from "./dates";
import type { Unit } from "./types";

// Short answers on the overview, written by hand. Each one shows the clause it rests on, and
// every date and phrase below is checked against that clause when the site builds: if the law
// changes under an answer, the build stops instead of publishing a stale answer.

const LINE = "ai-act";
const ADOPTED = "32024R1689";

/** A clause of the AI Act by key, in the newest text or the adopted one. Missing = build error. */
function clause(key: string, adopted = false): Unit {
	const doc = adopted ? ADOPTED : newestParsedDocument(LINE)?.id;
	const unit = doc ? getUnits(doc).find((u) => u.key === key) : undefined;
	if (!unit) throw new Error(`desk guide: no clause ${key} in ${doc}`);
	return unit;
}

function mustContain(unit: Unit, phrases: string[]): void {
	for (const p of phrases) {
		if (!unit.text.includes(p)) throw new Error(`desk guide: "${p}" is not in ${unit.locator} (${unit.document_id})`);
	}
}

export interface Quote {
	label: string;
	unit: Unit;
	href: string;
	source: string;
}

function quote(key: string, phrases: string[], label = "", adopted = false): Quote {
	const unit = clause(key, adopted);
	mustContain(unit, phrases);
	return { label, unit, href: unitHref(unit, LINE), source: documentById(unit.document_id)?.label ?? "" };
}

export interface Answer {
	id: string;
	question: string;
	answer: string[];
	quotes: Quote[];
	more: { href: string; text: string };
}

/** How many parts of the AI Act the newest text rewords, adds or removes. */
function changedParts(): { changed: number; added: number } {
	const newest = newestParsedDocument(LINE)?.id;
	let changed = 0;
	let added = 0;
	for (const p of getProvisions(LINE)) {
		const c = p.comparisons.find((x) => x.to_doc === newest);
		const moved = c?.pairs.filter((x) => x.status !== "unchanged") ?? [];
		if (!c || moved.length === 0) continue;
		if (c.pairs.every((x) => x.status === "added")) added++;
		else changed++;
	}
	return { changed, added };
}

export function getAnswers(): Answer[] {
	const { changed, added } = changedParts();
	return [
		{
			id: "high-risk",
			question: "When do the rules for high-risk AI start?",
			answer: [
				"2 December 2027 for the uses listed in Annex III, such as hiring and school admissions.",
				"2 August 2028 for AI in products covered by Annex I.",
				"The 2026 changes pushed both dates back.",
			],
			quotes: [
				quote("art-113/s2", ["2 August 2026"], "Before: the general date, which covered Annex III", true),
				quote("art-113/s3/c", ["Article 6(1)", "2 August 2027"], "Before: products", true),
				quote("art-113/s3/c", ["Chapter III, Sections 1, 2, and 3"], "Now"),
				quote("art-113/s3/c/i", ["2 December 2027", "Annex III"], "Now: Annex III uses"),
				quote("art-113/s3/c/ii", ["2 August 2028", "Annex I"], "Now: products"),
				quote("anx-iii/s4/a", ["admission"], "Annex III example"),
				quote("anx-iii/s5/a", ["recruitment or selection"], "Annex III example"),
			],
			more: { href: "/desk/ai-act/art-113/", text: "See every change to Article 113" },
		},
		{
			id: "new-bans",
			question: "Which bans started on 2 December 2026?",
			answer: [
				"Using AI to make fake intimate images of a real person without their consent.",
				"Using AI to make child sexual abuse material.",
				"Selling an AI system that can do this is banned in two cases: that is its purpose, or it makes this likely and lacks good safeguards. Some legal exceptions apply.",
			],
			quotes: [
				quote("art-113/s3/a", ["points (ba) and (bb)", "2 December 2026"], "Start date"),
				quote("art-5/1/ba", ["without that person's freely-given"], "First ban"),
				quote("art-5/1/bb", ["Directive 2011/93/EU", "'without right' defence"], "Second ban"),
				quote("art-5/1a/a/i", ["intended purpose"], "Selling, case one"),
				quote("art-5/1a/a/ii", ["reasonably foreseeable", "safeguards"], "Selling, case two"),
				quote("art-5/1a/b", ["uses the system for the purpose"], "Using"),
			],
			more: { href: "/desk/ai-act/art-5/", text: "Read all of Article 5" },
		},
		{
			id: "labels",
			question: "Does AI-made content have to be marked?",
			answer: [
				"Yes, with some exceptions. The company behind the AI must mark it so that software can detect it.",
				"AI systems on the market before 2 August 2026 had until 2 December 2026.",
			],
			quotes: [
				quote("art-50/2", ["marked in a machine-readable format", "shall not apply to the extent"], "The rule"),
				quote("art-111/4", ["2 August 2026", "2 December 2026"], "The deadline"),
			],
			more: { href: "/desk/ai-act/art-50/", text: "Read all of Article 50" },
		},
		{
			id: "literacy",
			question: "Must companies teach their staff about AI?",
			answer: [
				"Yes, but the wording changed in 2026.",
				"Before: take measures \u201cto ensure, to their best extent, a sufficient level\u201d.",
				"Now: take measures \u201cto support the development\u201d of it, with no specific level to guarantee.",
			],
			quotes: [
				quote("art-4/s1", ["to ensure, to their best extent, a sufficient level"], "Before", true),
				quote("art-4/1", ["to support the development", "guarantee any specific level"], "Now"),
			],
			more: { href: "/desk/ai-act/art-4/", text: "See every change to Article 4" },
		},
		{
			id: "how-much",
			question: "How much of the law changed in 2026?",
			answer: [`${changed} articles and annexes changed, and ${added} are new.`],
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

/** The dates that start something, in order. Each is checked against its clause. */
export function getMilestones(): Milestone[] {
	const rows: [string, string, string][] = [
		["2025-02-02", "The first bans start. So does the duty to support AI literacy.", "art-113/s3/a"],
		["2025-08-02", "Rules for general-purpose AI models, oversight bodies and most penalties start.", "art-113/s3/b"],
		["2026-07-27", "Changes to other EU laws start (Articles 102 to 110).", "art-113/s3/d"],
		["2026-08-02", "Everything without its own date starts.", "art-113/s2"],
		["2026-12-02", "Two more bans start: fake intimate images and child sexual abuse material.", "art-113/s3/a"],
		["2026-12-02", "Deadline for older AI systems to mark the content they make.", "art-111/4"],
		["2027-08-02", "Deadline for every EU country to have a supervised test space for AI.", "art-57/1"],
		["2027-12-02", "Rules for high-risk uses start (Annex III).", "art-113/s3/c/i"],
		["2028-08-02", "Rules for high-risk products start (Annex I).", "art-113/s3/c/ii"],
	];
	const out: Milestone[] = [];
	for (const [iso, text, key] of rows) {
		const unit = clause(key);
		mustContain(unit, [formatDate(iso)]);
		const item = { text, unit, href: unitHref(unit, LINE) };
		const last = out[out.length - 1];
		if (last?.iso === iso) last.items.push(item);
		else out.push({ iso, date: formatDate(iso), items: [item] });
	}
	return out;
}
