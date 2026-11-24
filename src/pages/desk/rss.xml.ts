import rss from "@astrojs/rss";
import { siteConfig } from "@/site.config";
import { getDigests } from "@/utils/desk/data";
import { digestDescription } from "@/utils/desk/feed";
import type { APIContext } from "astro";

export function GET(context: APIContext) {
	const items = getDigests().map((d) => ({
		title: `Desk digest ${d.id}`,
		description: digestDescription(d.prose),
		pubDate: new Date(d.manifest.generated),
		link: `/desk/digests/${d.id}/`,
	}));
	return rss({
		title: "Desk digests",
		description: "Digests of changes to EU AI legislation.",
		site: context.site ?? siteConfig.url,
		items,
	});
}
