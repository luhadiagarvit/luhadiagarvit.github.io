// The note under an Added or Removed clause that says where most of its words are.
// No runtime imports: the tests run this file directly under Node.
import type { PairChange } from "./types";

/**
 * The note text for a pair, or "" when it has no hint or the hinted clause cannot be found.
 * `locatorOf` gives a unit's locator as the site writes it, or undefined for an unknown unit.
 * `own` is the locator of the clause the note sits under: when the note would name that same label
 * (the other text has the same numbering), it says which text instead.
 */
export function hintNote(pair: Pick<PairChange, "from_hint" | "to_hint">, locatorOf: (id: string) => string | undefined, own?: string): string {
	if (pair.from_hint) {
		const where = locatorOf(pair.from_hint.unit);
		if (!where) return "";
		return where === own ? `Most of these words were already in ${where} of the older text.` : `Most of these words were already in ${where}.`;
	}
	if (pair.to_hint) {
		const where = locatorOf(pair.to_hint.unit);
		if (!where) return "";
		return where === own ? `Most of these words are now in ${where} of the newer text.` : `Most of these words are now in ${where}.`;
	}
	return "";
}
