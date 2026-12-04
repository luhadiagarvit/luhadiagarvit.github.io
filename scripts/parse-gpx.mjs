#!/usr/bin/env node
// Usage: node scripts/parse-gpx.mjs [gpx folder] [output folder]   (defaults private/gpx, src/content/trails)
// Reads GPX files and writes or updates src/content/trails/*.md. The logic lives in gpx.mjs.
import { readFile, writeFile, readdir, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { importHike } from "./gpx.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const dir = resolve(process.argv[2] ?? join(ROOT, "private", "gpx"));
const out = resolve(process.argv[3] ?? join(ROOT, "src", "content", "trails"));

let names;
try {
	names = (await readdir(dir)).filter((f) => f.toLowerCase().endsWith(".gpx")).sort();
} catch {
	console.log(`[trails] no folder at ${dir}; nothing to import.`);
	process.exit(0);
}
if (names.length === 0) {
	console.log("[trails] no .gpx files; nothing to import.");
	process.exit(0);
}

await mkdir(out, { recursive: true });
let failed = false;
for (const fileName of names) {
	try {
		const existing = [];
		for (const f of (await readdir(out)).filter((f) => f.endsWith(".md")))
			existing.push({ file: f, text: await readFile(join(out, f), "utf8") });
		const r = importHike({ xml: await readFile(join(dir, fileName), "utf8"), fileName, existing });
		if (r.text !== null) await writeFile(join(out, r.file), r.text);
		if (r.action === "conflict") failed = true;
		console.log(`[trails] ${r.message}`);
	} catch (e) {
		failed = true;
		console.error(`[trails] ${fileName}: ${e.message}`);
	}
}
process.exit(failed ? 1 : 0);
