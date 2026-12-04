import rss from "@astrojs/rss";
import { siteConfig } from "@/site.config";
import { documentById, getCorpus, getProvisions } from "@/utils/desk/data";
import { provisionHeading, provisionLabel } from "@/utils/desk/display";
import { provisionFeedItems } from "@/utils/desk/feed-items";
import type { APIContext } from "astro";

export function getStaticPaths() {
	return getCorpus().lines.flatMap((line) =>
		getProvisions(line.id).map((provision) => ({
			params: { line: line.id, provision: provision.key },
			props: { line, provision },
		})),
	);
}

export function GET(context: APIContext) {
	const { line, provision } = context.props;
	// Item links are absolute: rss() adds a slash after a relative one and that breaks the #anchor.
	const pageUrl = new URL(`/desk/${line.id}/${provision.key}/`, context.site ?? siteConfig.url).href;
	return rss({
		title: `${provisionHeading(provision)}, ${line.title}`,
		description: `Changes to ${provisionLabel(provision.key)} of the ${line.title}, text by text.`,
		site: pageUrl, // rss() has no channel link option; `site` becomes it
		items: provisionFeedItems(provision.comparisons, documentById, pageUrl),
	});
}
