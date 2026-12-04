// Separator lines: the source documents draw a line of underscores where an article's footnotes
// start. That is layout, not law, so the site hides these units wherever it shows or counts them.
// Placeholders (rows of dashes) and blank text are not separators.
// No runtime imports: the tests run this file directly under Node.

/** True when the text, trimmed, is one or more underscores and nothing else. */
export const isSeparator = (text: string): boolean => /^_+$/.test(text.trim());

interface Sides {
	from_unit: string | null;
	to_unit: string | null;
}

/** Drops a pair when each side is either missing or a separator line. `textOf` gives a unit's text. */
export function dropSeparatorPairs<T extends Sides>(pairs: T[], textOf: (id: string) => string | undefined): T[] {
	const gone = (id: string | null) => id === null || isSeparator(textOf(id) ?? "");
	return pairs.filter((p) => !(gone(p.from_unit) && gone(p.to_unit)));
}

interface HasPairs {
	pairs: Sides[];
}

/** A provision without separator lines: their ids leave every version, their pairs every comparison. */
export function hideSeparators<
	P extends { versions: Record<string, string[]>; comparisons: { pairs: Sides[] }[] },
>(provision: P, textOf: (id: string) => string | undefined): P {
	return {
		...provision,
		versions: Object.fromEntries(
			Object.entries(provision.versions).map(([doc, ids]) => [doc, ids.filter((id) => !isSeparator(textOf(id) ?? ""))]),
		),
		comparisons: provision.comparisons.map((c) => ({ ...c, pairs: dropSeparatorPairs(c.pairs, textOf) })),
	};
}

/** Digest items without separator pairs. An item whose pairs were all separators goes; one that had none stays. */
export function hideSeparatorsInDigestItems<I extends HasPairs>(items: I[], textOf: (id: string) => string | undefined): I[] {
	return items
		.map((i) => ({ item: { ...i, pairs: dropSeparatorPairs(i.pairs, textOf) }, before: i.pairs.length }))
		.filter(({ item, before }) => before === 0 || item.pairs.length > 0)
		.map(({ item }) => item);
}
