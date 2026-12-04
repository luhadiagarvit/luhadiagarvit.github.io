// Pure functions for turning a GPX recording into trail frontmatter. No file access.
import { XMLParser } from "fast-xml-parser";

export const SAMPLES = 128;
const PREFIX = /^(morning|afternoon|evening|night)[ _]hike[ _]at[ _]/i;

export function haversineKm(a, b) {
	const rad = (d) => (d * Math.PI) / 180;
	const x =
		Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
		Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
	return 2 * 6371 * Math.asin(Math.sqrt(x));
}

// A rise counts once it reaches 10 m from the last low; it ends after a 10 m drop from the last high.
export function ascentM(eles, threshold = 10) {
	if (eles.length === 0) return 0;
	let low = eles[0];
	let high = eles[0];
	let rising = false;
	let total = 0;
	for (const e of eles) {
		if (!rising) {
			if (e < low) low = e;
			if (e - low >= threshold) {
				rising = true;
				high = e;
			}
		} else {
			if (e > high) high = e;
			if (high - e >= threshold) {
				total += high - low;
				rising = false;
				low = e;
			}
		}
	}
	return rising ? total + (high - low) : total;
}

export function localDate(timeMs, lon) {
	return new Date(timeMs + Math.round(lon / 15) * 3600000).toISOString().slice(0, 10);
}

export const cleanName = (name) => String(name).replace(PREFIX, "").trim();

export function cleanPath(p) {
	return String(p)
		.replace(/^.*[\\/]/, "")
		.replace(/\.gpx$/i, "")
		.replace(PREFIX, "");
}

export const slugify = (s) =>
	String(s)
		.toLowerCase()
		.replace(/['\u2019]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");

const list = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

export function parseGpx(xml) {
	const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "" }).parse(xml);
	if (!doc?.gpx) throw new Error("not a GPX file");
	const trks = list(doc.gpx.trk);
	const points = [];
	for (const trk of trks)
		for (const seg of list(trk.trkseg))
			for (const p of list(seg.trkpt)) {
				const time = p.time ? Date.parse(p.time) : NaN;
				points.push({
					lat: Number(p.lat),
					lon: Number(p.lon),
					ele: p.ele == null ? NaN : Number(p.ele),
					time: Number.isFinite(time) ? time : null,
				});
			}
	if (points.length === 0) throw new Error("no track points");
	if (points.some((p) => !Number.isFinite(p.lat) || !Number.isFinite(p.lon))) throw new Error("bad track point");
	if (points.some((p) => !Number.isFinite(p.ele))) throw new Error("no heights");
	return { name: trks[0]?.name ?? doc.gpx.metadata?.name ?? "", points };
}

const round1 = (v) => Math.round(v * 10) / 10;

// First index whose cumulative distance reaches d (the moment the walker got there).
function reach(cum, d, from) {
	let j = from;
	while (j < cum.length - 1 && cum[j] < d) j++;
	return j;
}

// Faster than a hiker: 3 m/s on the flat; the vertical-kilometre record is about 36 m a minute.
const MAX_M_PER_MIN = 180;
const MAX_VERT_PER_MIN = 40;
const MARGIN_M = 50;

function cumulative(points) {
	const cum = [0];
	for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + haversineKm(points[i - 1], points[i]));
	return cum;
}

// Removes stretches of the recording that nobody can walk (GPS jumps, terrain-map spikes).
export function dropImpossible(points) {
	if (!points.every((p) => p.time != null)) return points;
	const cum = cumulative(points);
	const bad = new Array(points.length).fill(false);
	for (let i = 1; i < points.length; i++) {
		let j = i - 1;
		while (j >= 0 && points[i].time - points[j].time < 60000) j--;
		if (j < 0) continue;
		const min = (points[i].time - points[j].time) / 60000;
		const fast = ((cum[i] - cum[j]) * 1000) / min > MAX_M_PER_MIN;
		const steep = Math.abs(points[i].ele - points[j].ele) / min > MAX_VERT_PER_MIN;
		if (fast || steep) for (let k = j; k <= i; k++) bad[k] = true;
	}
	const stretches = [];
	for (let i = 0; i < points.length; i++) {
		if (!bad[i]) continue;
		let e = i;
		while (e + 1 < points.length && bad[e + 1]) e++;
		stretches.push([cum[i] - MARGIN_M / 1000, cum[e] + MARGIN_M / 1000]);
		i = e;
	}
	return points.filter(
		(_, k) => k === 0 || k === points.length - 1 || !stretches.some(([lo, hi]) => cum[k] > lo && cum[k] < hi),
	);
}

export function measure(all) {
	const points = dropImpossible(all);
	const n = points.length;
	const cum = cumulative(points);
	const total = cum[n - 1];
	const at = (i) => (total === 0 ? 0 : (i / (SAMPLES - 1)) * total);

	// Height at distance d, straight line between points.
	const heightAt = (d) => {
		const j = reach(cum, d, 0);
		if (j === 0 || cum[j] === cum[j - 1]) return points[j].ele;
		const t = (d - cum[j - 1]) / (cum[j] - cum[j - 1]);
		return points[j - 1].ele + t * (points[j].ele - points[j - 1].ele);
	};
	// Integral of the height up to distance d (trapezoids; zero-length steps add nothing).
	const areaExact = (d) => {
		let a = 0;
		for (let i = 1; i < n && cum[i - 1] < d; i++) {
			const len = cum[i] - cum[i - 1];
			if (len === 0) continue;
			const end = Math.min(cum[i], d);
			const t = (end - cum[i - 1]) / len;
			const eEnd = points[i - 1].ele + t * (points[i].ele - points[i - 1].ele);
			a += ((points[i - 1].ele + eEnd) / 2) * (end - cum[i - 1]);
		}
		return a;
	};

	const half = Math.max(0.1, total / (SAMPLES - 1)) / 2;
	const profile = [];
	for (let i = 0; i < SAMPLES; i++) {
		const lo = Math.max(0, at(i) - half);
		const hi = Math.min(total, at(i) + half);
		profile.push(hi > lo ? (areaExact(hi) - areaExact(lo)) / (hi - lo) : heightAt(at(i)));
	}
	const eles = points.map((p) => p.ele);
	const maxI = eles.indexOf(Math.max(...eles));
	const shown = profile.map(Math.round);
	shown[Math.min(SAMPLES - 1, Math.round(total === 0 ? 0 : (cum[maxI] / total) * (SAMPLES - 1)))] = Math.round(eles[maxI]);

	// Climb: heights every 10 m, each smoothed over the five before and after, then rises of 10 m or more.
	const raw = [];
	for (let d = 0; d <= total + 1e-9; d += 0.01) raw.push(heightAt(Math.min(d, total)));
	const smooth = raw.map((_, i) => {
		const w = raw.slice(Math.max(0, i - 5), i + 6);
		return w.reduce((a, b) => a + b, 0) / w.length;
	});

	const timed = points.every((p) => p.time != null);
	const duration_min = timed ? Math.max(0, Math.round((points[n - 1].time - points[0].time) / 60000)) : 0;
	let minutes;
	if (timed) {
		minutes = [];
		let j = 0;
		for (let i = 0; i < SAMPLES; i++) {
			const d = at(i);
			j = reach(cum, d, j);
			let ms = points[j].time;
			if (j > 0 && cum[j] > cum[j - 1]) {
				const t = (d - cum[j - 1]) / (cum[j] - cum[j - 1]);
				ms = points[j - 1].time + t * (points[j].time - points[j - 1].time);
			}
			const m = (ms - points[0].time) / 60000;
			minutes.push(Math.min(duration_min, Math.max(m, minutes[i - 1] ?? 0)));
		}
		minutes[0] = 0;
		minutes[SAMPLES - 1] = duration_min;
		minutes = minutes.map(round1);
	}

	// Places at the sample distances, drawn in a 0-100 box, north up, same scale both ways.
	const lats = points.map((p) => p.lat);
	const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
	const k = Math.cos((midLat * Math.PI) / 180);
	const xy = [];
	let j = 0;
	for (let i = 0; i < SAMPLES; i++) {
		const d = at(i);
		j = reach(cum, d, j);
		let lat = points[j].lat;
		let lon = points[j].lon;
		if (j > 0 && cum[j] > cum[j - 1]) {
			const t = (d - cum[j - 1]) / (cum[j] - cum[j - 1]);
			lat = points[j - 1].lat + t * (lat - points[j - 1].lat);
			lon = points[j - 1].lon + t * (lon - points[j - 1].lon);
		}
		xy.push([lon * k, -lat]);
	}
	const xs = xy.map((p) => p[0]);
	const ys = xy.map((p) => p[1]);
	const w = Math.max(...xs) - Math.min(...xs);
	const h = Math.max(...ys) - Math.min(...ys);
	const scale = Math.max(w, h) > 0 ? 92 / Math.max(w, h) : 0;
	const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
	const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
	const route = xy.flatMap(([x, y]) => [round1(50 + (x - cx) * scale), round1(50 + (y - cy) * scale)]);

	return {
		km: Math.round(total * 100) / 100,
		ascent_m: Math.round(ascentM(smooth)),
		duration_min,
		elevation_profile: shown,
		minutes,
		route,
		date: points[0].time != null ? localDate(points[0].time, points[0].lon) : undefined,
	};
}

// --- frontmatter -----------------------------------------------------------

const MEASURED_KEYS = ["km", "ascent_m", "duration_min", "elevation_profile", "minutes", "route"];
const FRONT = /^---(\r?\n)([\s\S]*?)(\r?\n)---(?=\r?\n|$)/;

function readGpxPath(inner) {
	const m = inner.match(/^gpx_path:[ \t]*(.*?)[ \t]*$/m);
	return m ? m[1].replace(/^(["'])(.*)\1$/, "$2") : null;
}

// Replaces only the measured lines; every other byte stays as it was.
function updateText(text, measured) {
	const m = text.match(FRONT);
	const start = 3 + m[1].length;
	const parts = m[2].split(/(\r?\n)/); // line, eol, line, eol, ...
	const lines = [];
	for (let i = 0; i < parts.length; i += 2) lines.push([parts[i], parts[i + 1] ?? ""]);
	for (const key of MEASURED_KEYS) {
		if (measured[key] === undefined) continue;
		const at = lines.findIndex(([l]) => l.startsWith(key + ":"));
		if (at < 0) {
			lines[lines.length - 1][1] = m[3];
			lines.push([`${key}: ${measured[key]}`, ""]);
			continue;
		}
		lines[at][0] = `${key}: ${measured[key]}`;
	}
	return text.slice(0, start) + lines.map((l) => l.join("")).join("") + text.slice(start + m[2].length);
}

const ORDER = [
	"name", "park", "date", "km", "ascent_m", "duration_min", "gpx_path",
	"elevation_profile", "minutes", "route", "photos", "featured",
];

// Returns { action: "update" | "create" | "skip" | "conflict", file, text, message }.
export function importHike({ xml, fileName, existing }) {
	const { name, points } = parseGpx(xml);
	const m = measure(points);
	const path = cleanPath(fileName);
	const measured = {
		km: m.km,
		ascent_m: m.ascent_m,
		duration_min: m.duration_min,
		elevation_profile: `[${m.elevation_profile.join(", ")}]`,
		minutes: m.minutes && `[${m.minutes.join(", ")}]`,
		route: `[${m.route.join(", ")}]`,
	};
	for (const e of existing) {
		const front = e.text.match(FRONT);
		const gp = front && readGpxPath(front[2]);
		if (gp && cleanPath(gp) === path)
			return { action: "update", file: e.file, text: updateText(e.text, measured), message: `updated ${e.file}` };
	}
	if (!m.date) return { action: "skip", file: null, text: null, message: `${fileName}: no date (no times), skipped` };
	const clean = cleanName(name || path.replace(/_/g, " "));
	const file = `${m.date}-${slugify(clean)}.md`;
	if (existing.some((e) => e.file === file))
		return {
			action: "conflict",
			file,
			text: null,
			message: `${fileName}: ${file} already exists and belongs to another recording; not changed`,
		};
	const f = {
		...measured,
		name: JSON.stringify(clean),
		park: '""',
		date: m.date,
		gpx_path: JSON.stringify(path),
		photos: "[]",
		featured: "false",
	};
	const lines = ORDER.filter((k) => f[k] !== undefined).map((k) => `${k}: ${f[k]}`);
	return {
		action: "create",
		file,
		text: `---\n${lines.join("\n")}\n---\n\n`,
		message: `created ${file}; park is empty, set it by hand`,
	};
}
