// The question test set: real questions, the real model, the site's own copy of the law.
// Run it with `pnpm eval` after setting GEMINI_API_KEY in your terminal. Not part of `pnpm test`.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { handleDeskAsk, type Trace } from "../src/desk-ask";
// @ts-expect-error plain JS helper
import { localD1, siteDocuments } from "./local-env.mjs";

type Question = { q: string; any?: string[]; none?: true };
type Unit = { id: string; key: string; text: string };
type Doc = { id: string; units: Unit[] };
type Shown = { shows: string[]; locator: string; url: string; lines: { text: string; dim: boolean }[] };
// QUESTIONS=questions-fresh.json names another set in this folder.
const QUESTIONS = JSON.parse(readFileSync(new URL(`./${process.env.QUESTIONS ?? "questions.json"}`, import.meta.url), "utf8")) as Question[];
const MODEL = process.env.DESK_ASK_MODEL ?? "gemini-3.1-flash-lite";

describe.skipIf(!process.env.GEMINI_API_KEY)("question test set", () => {
	it("picks the right passages", { timeout: 900_000 }, async () => {
		const documents = siteDocuments(new URL("../../src/data/desk", import.meta.url).pathname) as Doc[];
		// The law as it stands now: the answer is built from it. A link's page is its fourth path part, and an annex link may have no spot on the page.
		const now = documents.filter((d) => d.id.startsWith("02024R1689-")).sort((x, y) => x.id.localeCompare(y.id)).at(-1)!;
		// Right when the expected clause is there to read, word for word, and not as a dimmed context line.
		const reads = (shown: Shown, key: string) =>
			shown.url.split("/")[3] === key.split("/")[0] && shown.lines.some((l) => !l.dim && l.text === now.units.find((u) => u.key === key)!.text);
		const env = {
			DESK_DB: localD1(documents),
			GEMINI_API_KEY: process.env.GEMINI_API_KEY,
			DESK_ASK_MODEL: MODEL,
			DESK_ASK_LIMIT: { limit: async () => ({ success: true }) },
		} as never;
		const lines: string[] = [];
		let right = 0;
		for (const { q, any, none } of QUESTIONS) {
			const started = Date.now();
			const steps: string[] = [];
			const trace: Trace = (event) => {
				if (event.step === "articles") return void steps.push(`articles: ${event.ids.join(", ") || "none"}`);
				// A pick is dropped when it names no clause, names a heading, or repeats a clause.
				const seen = new Set<unknown>();
				const picks = event.picks.map((p) => {
					const dropped = !p.key || !p.key.includes("/") || seen.has(p.clause);
					seen.add(p.clause);
					return `${p.key ?? `no clause ${String(p.clause)}`} (${String(p.shows)})${dropped ? " DROPPED" : ""}`;
				});
				steps.push(`picks: ${picks.join(", ") || "none"}`);
			};
			const res = await handleDeskAsk(new Request("https://x/api/desk/ask", { method: "POST", body: JSON.stringify({ question: q }) }), env, fetch, trace);
			const { passages = [], error } = (await res.json()) as { passages?: Shown[]; error?: string };
			const ok = !error && (none ? passages.length === 0 : passages.some((p) => any!.some((key) => reads(p, key))));
			const summary = passages.map((p) => `${p.shows.join("+")}: ${p.locator} (${p.lines.filter((l) => !l.dim).length} lines)`);
			if (ok) right++;
			lines.push(`${ok ? "right" : "WRONG"}  ${q}  (${Date.now() - started} ms)\n       ${error ?? (summary.join(", ") || "no passages")}${steps.map((l) => `\n       ${l}`).join("")}`);
		}
		console.log(`${lines.join("\n")}\n\n${MODEL}: ${right} of ${QUESTIONS.length} right`);
		expect(right).toBe(QUESTIONS.length);
	});
});
