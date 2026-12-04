// Every key a question of the test set expects must name a unit of the current text. No model call.
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS helper
import { currentKeys, questionSets } from "../eval/local-env.mjs";

type Question = { q: string; any?: string[]; none?: true };

describe("the question test set", () => {
	it("expects only units of the current text", () => {
		const keys = currentKeys() as Set<string>;
		const sets = questionSets() as { file: string; questions: Question[] }[];
		expect(sets.length).toBeGreaterThan(0);
		const problems: string[] = [];
		for (const { file, questions } of sets) {
			for (const { q, any, none } of questions) {
				if (Boolean(any) === Boolean(none)) problems.push(`${file}: "${q}" needs either any or none`);
				for (const key of any ?? []) if (!keys.has(key)) problems.push(`${file}: ${key}`);
			}
		}
		expect(problems).toEqual([]);
	});
});
