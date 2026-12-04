// Mirrors the JSON published by the desk engine into src/data/desk/.
// Every file carries `"schema": 1`.

export interface Line {
	id: string;
	title: string;
	documents: string[];
}

export interface DeskDocument {
	id: string;
	line: string;
	label: string;
	date: string;
	kind: "act" | "consolidated" | "proposal" | "council" | "amending-act" | "ep-amendments";
	parsed: boolean;
	human_url: string;
}

export interface Corpus {
	schema: 1;
	generated: string;
	lines: Line[];
	documents: DeskDocument[];
}

export interface Unit {
	id: string;
	document_id: string;
	kind: "recital" | "article" | "paragraph" | "point" | "annex" | "instruction";
	key: string;
	provision: string;
	locator: string;
	text: string;
	order: number;
	amended_by: string | null;
	targets: string[];
}

export interface UnitsFile {
	schema: 1;
	document: string;
	units: Unit[];
}

export type DiffOp = ["eq" | "ins" | "del", string];

export interface PairChange {
	from_unit: string | null;
	to_unit: string | null;
	status: "unchanged" | "modified" | "added" | "deleted";
	ops: DiffOp[];
	tags: string[];
	/** On an added clause: the older clause that held most of its words, and the diff from it. */
	from_hint?: { unit: string; share: number; ops: DiffOp[] };
	/** On a removed clause: the newer clause that holds most of its words. */
	to_hint?: { unit: string; share: number };
}

export interface Comparison {
	from_doc: string;
	to_doc: string;
	pairs: PairChange[];
}

export interface Provision {
	key: string;
	title: string;
	versions: Record<string, string[]>;
	comparisons: Comparison[];
}

export interface Edge {
	from_unit: string;
	to_unit: string;
	type: "reuse-verbatim" | "reuse-close";
	score: number;
}

export interface AmendmentLink {
	target_line: string;
	target: string;
	adopted: string[];
	proposed: string[];
}

export interface ClauseRef {
	unit: string;
	document: string;
	locator: string;
	text: string;
}

export interface DateRecord {
	clause_key: string;
	line: string;
	status: "unchanged" | "changed" | "added" | "removed";
	before: ClauseRef | null;
	after: ClauseRef | null;
	dates_before: string[];
	dates_after: string[];
}

export interface CitationRef {
	unit: string;
	quote: string;
}

export interface CitedSentence {
	text: string;
	citations: CitationRef[];
}

export interface ProseResult {
	status: "ok" | "refused" | "error" | "skipped";
	model: string | null;
	sentences: CitedSentence[];
	withheld: Record<string, number>;
}

export interface DigestItem {
	kind: "changed_provision" | "new_document" | "date_change";
	line: string;
	document: string | null;
	provision: string | null;
	pairs: PairChange[];
	date_record: DateRecord | null;
}

export interface CoverageGap {
	source: string;
	reason: string;
}

export interface Manifest {
	schema: 1;
	generated: string;
	code_rev: string;
	documents: Record<string, string>;
	model: string | null;
	coverage_gaps: CoverageGap[];
}

export interface Digest {
	schema: 1;
	id: string;
	kind: "baseline" | "update";
	items: DigestItem[];
	prose: ProseResult;
	coverage_gaps: CoverageGap[];
	manifest: Omit<Manifest, "schema" | "coverage_gaps">;
}

export interface Correction {
	date: string;
	what: string;
	fixed_in: string;
}
