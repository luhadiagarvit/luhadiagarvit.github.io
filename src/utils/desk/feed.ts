import { getUnit } from "./data";
import type { ProseResult } from "./types";

/** RSS item description: passed sentences each followed by their cited locators, else the no-summary line. */
export function digestDescription(prose: ProseResult): string {
	if (prose.status !== "ok" || prose.sentences.length === 0) return "No written summary this run.";
	return prose.sentences
		.map((s) => {
			const locs = s.citations.map((c) => getUnit(c.unit)?.locator).filter((l): l is string => !!l);
			return locs.length ? `${s.text} (${locs.join("; ")})` : s.text;
		})
		.join(" ");
}

/** The whole-law feed, announced in the head of the Desk front page and of each digest. */
export const DIGEST_FEED = { href: "/desk/rss.xml", title: "Desk digests" };
