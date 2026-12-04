// Pure parts of a provision's feed. No imports from data.ts, so Node can run the tests directly.

interface Pair {
	status: "unchanged" | "modified" | "added" | "deleted";
}
interface Comparison {
	from_doc: string;
	to_doc: string;
	pairs: Pair[];
}
interface DocInfo {
	label: string;
	date: string;
}

/** "3 passages changed, 1 added, 2 removed." Only the non-zero counts; "" when nothing changed. */
export function changeSummary(pairs: Pair[]): string {
	const n = (s: Pair["status"]) => pairs.filter((p) => p.status === s).length;
	const modified = n("modified");
	const parts = [
		modified > 0 && `${modified} ${modified === 1 ? "passage" : "passages"} changed`,
		n("added") > 0 && `${n("added")} added`,
		n("deleted") > 0 && `${n("deleted")} removed`,
	].filter(Boolean);
	return parts.length ? `${parts.join(", ")}.` : "";
}

/** One item per comparison with a real change, newest text first. `pageUrl` is the article page. */
export function provisionFeedItems(
	comparisons: Comparison[],
	docOf: (id: string) => DocInfo | undefined,
	pageUrl: string,
) {
	return comparisons
		.filter((c) => c.pairs.some((p) => p.status !== "unchanged"))
		.map((c) => {
			const doc = docOf(c.to_doc);
			if (!doc) throw new Error(`Comparison names a document that is not in the corpus: ${c.to_doc}`);
			return {
				title: `Changed in ${doc.label}`,
				description: changeSummary(c.pairs),
				pubDate: new Date(`${doc.date}T00:00:00Z`),
				link: `${pageUrl}#c-${c.to_doc}`,
			};
		})
		.reverse()
		.sort((a, b) => b.pubDate.getTime() - a.pubDate.getTime());
}
