// The note under an Added or Removed clause that says where most of its words are.
// No runtime imports: the tests run this file directly under Node.
import type { PairChange } from "./types";

/**
 * The note text for a pair, or "" when it has no hint or the hinted clause cannot be found.
 * `locatorOf` gives a unit's locator as the site writes it, or undefined for an unknown unit.
 */
export function hintNote(pair: Pick<PairChange, "from_hint" | "to_hint">, locatorOf: (id: string) => string | undefined): string {
	if (pair.from_hint) {
		const where = locatorOf(pair.from_hint.unit);
		return where ? `Most of these words were already in ${where}.` : "";
	}
	if (pair.to_hint) {
		const where = locatorOf(pair.to_hint.unit);
		return where ? `Most of these words are now in ${where}.` : "";
	}
	return "";
}
