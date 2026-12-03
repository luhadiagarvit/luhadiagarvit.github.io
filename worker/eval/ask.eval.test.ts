// The question test set: real questions, the real model, the site's own copy of the law.
// Run it with `pnpm eval` after setting GEMINI_API_KEY in your terminal. Not part of `pnpm test`.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { handleDeskAsk } from "../src/desk-ask";
// @ts-expect-error plain JS helper
import { localD1, siteDocuments } from "./local-env.mjs";

type Question = { q: string; any?: string[]; none?: true };
type Unit = { id: string; key: string };
const QUESTIONS = JSON.parse(readFileSync(new URL("./questions.json", import.meta.url), "utf8")) as Question[];
const MODEL = process.env.DESK_ASK_MODEL ?? "gemini-3.1-flash-lite";

describe.skipIf(!process.env.GEMINI_API_KEY)("question test set", () => {
	it("picks the right passages", { timeout: 900_000 }, async () => {
		const documents = siteDocuments(new URL("../../src/data/desk", import.meta.url).pathname) as { units: Unit[] }[];
		const keyOf = new Map(documents.flatMap((d) => d.units.map((u) => [u.id, u.key])));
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
			const res = await handleDeskAsk(new Request("https://x/api/desk/ask", { method: "POST", body: JSON.stringify({ question: q }) }), env);
			const { passages = [], error } = (await res.json()) as { passages?: { shows: string; url: string }[]; error?: string };
			const picked = passages.map((p) => ({ shows: p.shows, key: keyOf.get(p.url.split("#u-")[1]!) ?? "?" }));
			const ok = !error && (none ? picked.length === 0 : picked.some((p) => any!.includes(p.key)));
			if (ok) right++;
			lines.push(`${ok ? "right" : "WRONG"}  ${q}  (${Date.now() - started} ms)\n       ${error ?? (picked.map((p) => `${p.shows}: ${p.key}`).join(", ") || "no passages")}`);
		}
		console.log(`${lines.join("\n")}\n\n${MODEL}: ${right} of ${QUESTIONS.length} right`);
		expect(right).toBe(QUESTIONS.length);
	});
});
