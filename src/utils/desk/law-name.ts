// How the law names a place in itself. Pure: used by the site's pages and by the Worker.
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/**
 * "Art. 113, subpara. 3, point (a)" -> "Art. 113, third paragraph, point (a)", as the law says it.
 * An article with one paragraph is just "Art. 3, point (4)". `has` says whether a key exists in the same text.
 */
export function lawName(locator: string, key: string, has: (key: string) => boolean): string {
	return locator.replace(/^(Art\. [^,]+), subpara\. (\d+)/, (all, art: string, n: string) => {
		const base = key.slice(0, key.lastIndexOf(`/s${n}`));
		const inNumbered = art.includes("(");
		if (n === "1" && !has(`${base}/s2`)) return art;
		const word = ORDINALS[Number(n) - 1];
		return word ? `${art}, ${word} ${inNumbered ? "subparagraph" : "paragraph"}` : all;
	});
}
