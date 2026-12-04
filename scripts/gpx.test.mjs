import test from "node:test";
import assert from "node:assert/strict";
import {
	SAMPLES,
	haversineKm,
	ascentM,
	localDate,
	cleanName,
	cleanPath,
	parseGpx,
	measure,
	importHike,
	dropImpossible,
	slugify,
} from "./gpx.mjs";

const T0 = Date.parse("2020-06-15T12:00:00Z");
// A straight walk north along one meridian: n+1 points, ~111 m apart.
function line(n, { ele = () => 0, time = (i) => T0 + i * 60000, lon = 8 } = {}) {
	return Array.from({ length: n + 1 }, (_, i) => ({
		lat: 46 + i * 0.001,
		lon,
		ele: ele(i),
		time: time(i),
	}));
}
function gpx(points, name = "Afternoon hike at Test Ridge", { times = true } = {}) {
	const pts = points
		.map(
			(p) =>
				`<trkpt lat="${p.lat}" lon="${p.lon}"><ele>${p.ele}</ele>${
					times && p.time != null ? `<time>${new Date(p.time).toISOString()}</time>` : ""
				}</trkpt>`,
		)
		.join("");
	return `<?xml version="1.0"?><gpx><trk><name><![CDATA[${name}]]></name><trkseg>${pts}</trkseg></trk></gpx>`;
}

const hiker = (n, { lat = (i) => 46 + i * 0.00009, ele = () => 0 } = {}) =>
	Array.from({ length: n }, (_, i) => ({ lat: lat(i), lon: 8, ele: ele(i), time: T0 + i * 10000 })); // ~1 m/s

test("rule 1: 128 samples, distance is summed across segments in file order", () => {
	assert.equal(SAMPLES, 128);
	const m = measure(line(50));
	assert.equal(m.elevation_profile.length, 128);
	assert.equal(m.route.length, 256);
	const expected = haversineKm({ lat: 46, lon: 8 }, { lat: 46.05, lon: 8 });
	assert.ok(Math.abs(m.km - Math.round(expected * 100) / 100) < 0.011);
	const doc = parseGpx(
		`<gpx><trk><trkseg><trkpt lat="1" lon="1"><ele>0</ele></trkpt><trkpt lat="1.01" lon="1"><ele>0</ele></trkpt></trkseg><trkseg><trkpt lat="1.02" lon="1"><ele>0</ele></trkpt></trkseg></trk></gpx>`,
	);
	assert.equal(doc.points.length, 3);
	const km = measure(doc.points).km;
	assert.ok(Math.abs(km - 2.22) < 0.01);
});

test("rule 2: profile is a distance-weighted window average; highest is pinned, lowest is not", () => {
	// one-point summit spike in the middle of a gentle climb
	const pts = line(100, { time: () => null, ele: (i) => (i === 75 ? 500 : i < 50 ? 100 : 100 + (i - 50)) });
	const m = measure(pts);
	assert.equal(m.low_m, undefined);
	assert.equal(m.high_m, undefined);
	assert.equal(Math.max(...m.elevation_profile), 500, "highest sample equals the highest point");
	assert.equal(m.elevation_profile.filter((v) => v === 500).length, 1, "only one sample is pinned");
	// a dip: the average over the window is above the lowest point, and it is not pinned
	const dip = measure(line(100, { time: () => null, ele: (i) => (i === 40 ? 0 : 100) }));
	assert.ok(Math.min(...dip.elevation_profile) > 0, "lowest is not pinned");
	// window average differs from the point value: sample 64 sits at the spike's foot
	const spike = measure(line(127, { time: () => null, ele: (i) => (i === 64 ? 300 : 100) })).elevation_profile;
	assert.ok(spike[63] > 100 && spike[63] < 300, `neighbour is a blend, got ${spike[63]}`);
	// distance weighting: uneven point spacing must not shift the profile
	const uneven = [
		{ lat: 46, lon: 8, ele: 0, time: T0 },
		...Array.from({ length: 90 }, (_, i) => ({ lat: 46 + (i + 1) * 0.00001, lon: 8, ele: 0, time: T0 + 1 })),
		{ lat: 46.01, lon: 8, ele: 100, time: T0 + 1000 },
	];
	const u = measure(uneven).elevation_profile;
	// point-count averaging would give about 0; distance weighting gives about 45
	assert.ok(Math.abs(u[64] - 45) <= 3, `mid sample ${u[64]}`);
	assert.ok(u.every(Number.isInteger));
});

test("rule 2: window is 100 m or one step, whichever is longer", () => {
	// a 3 km walk has steps of ~24 m; one spiked point must reach samples up to 50 m either side
	const pts = hiker(300, { ele: (i) => (i === 150 ? 100 : 0) }).map((p) => ({ ...p, time: null }));
	const touched = measure(pts).elevation_profile.filter((v) => v > 0).length;
	assert.ok(touched >= 4, `touched ${touched}`);
});

test("rule 3: ascent counts a rise once it reaches 10 m", () => {
	assert.equal(ascentM([0, 50, 20, 70]), 100);
	assert.equal(ascentM([0, 9, 0]), 0);
	assert.equal(ascentM([0, 10]), 10);
	const noise = Array.from({ length: 200 }, (_, i) => (i % 2 ? 3 : -3));
	assert.equal(ascentM(noise), 0);
	const climb = Array.from({ length: 300 }, (_, i) => i / 3 + (i % 2 ? 3 : -3));
	const a = ascentM(climb);
	assert.ok(a >= 94 && a <= 106, `got ${a}`);
});

test("climb: sawtooth noise at every 10 m gives 0; a steady climb with it stays near its height", () => {
	const step = 0.01 / ((6371 * Math.PI) / 180); // 10 m of latitude
	const walk = (ele) => Array.from({ length: 301 }, (_, i) => ({ lat: 46 + i * step, lon: 8, ele: ele(i), time: T0 + i * 10000 }));
	assert.equal(measure(walk((i) => (i % 2 ? 8 : -8))).ascent_m, 0);
	const m = measure(walk((i) => i + (i % 2 ? 8 : -8)));
	assert.ok(m.ascent_m >= 285 && m.ascent_m <= 315, `got ${m.ascent_m}`);
});

test("rule 4: minutes follow the walker, rests show as jumps", () => {
	// 50 steps in 50 min, then a 30 min rest at the same spot, then 50 steps in 50 min.
	const pts = [];
	for (let i = 0; i <= 50; i++) pts.push({ lat: 46 + i * 0.001, lon: 8, ele: 0, time: T0 + i * 60000 });
	pts.push({ lat: 46.05, lon: 8, ele: 0, time: T0 + 80 * 60000 });
	for (let i = 1; i <= 50; i++) pts.push({ lat: 46.05 + i * 0.001, lon: 8, ele: 0, time: T0 + (80 + i) * 60000 });
	const m = measure(pts);
	assert.equal(m.duration_min, 130);
	assert.equal(m.minutes.length, 128);
	assert.equal(m.minutes[0], 0);
	assert.equal(m.minutes[127], 130);
	for (let i = 1; i < 128; i++) assert.ok(m.minutes[i] >= m.minutes[i - 1]);
	const jumps = m.minutes.map((v, i) => (i ? v - m.minutes[i - 1] : 0));
	assert.ok(Math.max(...jumps) > 25, "rest should be one big jump");
	assert.ok(m.minutes.every((v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-9));
});

test("rule 4: times out of order never make minutes go down", () => {
	const pts = line(40, { time: (i) => T0 + (i === 20 ? 56 : i * 3) * 60000 });
	const m = measure(pts);
	for (let i = 1; i < 128; i++) assert.ok(m.minutes[i] >= m.minutes[i - 1], `drops at ${i}`);
});

test("rule 4/5: no times means no minutes and duration 0", () => {
	const m = measure(line(20, { time: () => null }));
	assert.equal(m.minutes, undefined);
	assert.equal(m.duration_min, 0);
	const partial = measure(line(20, { time: (i) => (i === 5 ? null : T0 + i * 60000) }));
	assert.equal(partial.minutes, undefined);
});

test("rule 5: duration is whole minutes first to last", () => {
	const m = measure(line(10, { time: (i) => T0 + i * 90000 }));
	assert.equal(m.duration_min, 15);
});

test("rule 6: local date from longitude", () => {
	assert.equal(localDate(Date.parse("2020-03-02T02:00:00Z"), -90), "2020-03-01");
	assert.equal(localDate(Date.parse("2020-06-15T12:00:00Z"), 8), "2020-06-15");
	assert.equal(measure(line(5, { lon: -90, time: (i) => Date.parse("2020-03-02T02:00:00Z") + i * 1000 })).date, "2020-03-01");
	assert.equal(measure(line(5, { time: () => null })).date, undefined);
});

test("rule 7: leading time-of-day phrase is stripped from names", () => {
	assert.equal(cleanName("Morning hike at Test Ridge"), "Test Ridge");
	assert.equal(cleanName("afternoon HIKE AT Foo"), "Foo");
	assert.equal(cleanName("Evening hike at X"), "X");
	assert.equal(cleanName("Night hike at X"), "X");
	assert.equal(cleanName("A Morning hike at the lake"), "A Morning hike at the lake");
	assert.equal(cleanName("Test Falls"), "Test Falls");
});

test("rule 8: gpx_path has no folder, extension or time of day", () => {
	assert.equal(cleanPath("Afternoon_hike_at_Test_Ridge_Loop_Trail.gpx"), "Test_Ridge_Loop_Trail");
	assert.equal(cleanPath("Evening_hike_at_Lakeside.gpx"), "Lakeside");
	assert.equal(cleanPath("private/gpx/Test_Peak.gpx"), "Test_Peak");
	assert.equal(cleanPath("Test_Peak"), "Test_Peak");
	assert.equal(cleanPath("/a/b/Night_hike_at_X.gpx"), "X");
});

test("rule 9: route is a centred, equal-scale 0-100 drawing, north up", () => {
	const m = measure(line(50));
	const xs = m.route.filter((_, i) => i % 2 === 0);
	const ys = m.route.filter((_, i) => i % 2 === 1);
	assert.equal(m.route.length, 256);
	assert.ok(m.route.every(Number.isFinite));
	assert.equal(Math.max(...ys) - Math.min(...ys), 92);
	assert.equal(Math.min(...ys), 4);
	assert.ok(ys[0] > ys[127], "first point is south, so larger y");
	assert.ok(xs.every((x) => x === 50), "a north-south line is centred in x");
	assert.ok(m.route.every((v) => Math.abs(v * 10 - Math.round(v * 10)) < 1e-9));
	// east-west line: longitude scaled by cos(lat)
	const ew = measure(Array.from({ length: 20 }, (_, i) => ({ lat: 60, lon: i * 0.01, ele: 0, time: null })));
	const ex = ew.route.filter((_, i) => i % 2 === 0);
	assert.equal(Math.max(...ex) - Math.min(...ex), 92);
	// scale is equal both ways: 0.05 deg lat north vs 0.1 deg lon at lat 60 are the same length
	const sq = measure([
		{ lat: 60, lon: 0, ele: 0, time: null },
		{ lat: 60.05, lon: 0.1, ele: 0, time: null },
	]);
	const sx = sq.route.filter((_, i) => i % 2 === 0);
	const sy = sq.route.filter((_, i) => i % 2 === 1);
	assert.ok(Math.abs(Math.max(...sx) - Math.min(...sx) - (Math.max(...sy) - Math.min(...sy))) < 1.5);
});

test("rule 9: single spot and straight line do not give NaN", () => {
	const spot = measure([
		{ lat: 46, lon: 8, ele: 10, time: null },
		{ lat: 46, lon: 8, ele: 10, time: null },
	]);
	assert.ok(spot.route.every(Number.isFinite));
	assert.ok(spot.elevation_profile.every(Number.isFinite));
	const one = measure([{ lat: 46, lon: 8, ele: 10, time: null }]);
	assert.ok(one.route.every(Number.isFinite));
	assert.equal(one.km, 0);
});

const EXISTING = `---
name: "Own Name"
park: "Own Park"
date: 2020-01-02
km: 1
ascent_m: 1
duration_min: 0
gpx_path: "private/gpx/Test_Ridge.gpx"
alltrails_url: "https://example.com/x"
elevation_profile: [1, 2]
photos: ["a.jpg"]
featured: true
---

My own text.
`;
const reimport = (text, xml = gpx(line(30))) =>
	importHike({ xml, fileName: "Afternoon_hike_at_Test_Ridge.gpx", existing: [{ file: "own.md", text }] });
const MEASURED = /^(km|ascent_m|duration_min|elevation_profile|minutes|route):.*$/gm;

test("rule 10: re-import changes only the measured lines, and is idempotent", () => {
	const first = reimport(EXISTING);
	assert.equal(first.action, "update");
	assert.equal(first.file, "own.md");
	assert.match(first.text, /gpx_path: "private\/gpx\/Test_Ridge.gpx"\n/);
	assert.match(first.text, /minutes: \[/);
	assert.match(first.text, /route: \[/);
	assert.doesNotMatch(first.text, /low_m|high_m/);
	// every unmeasured line is identical and in the same order
	const keep = (t) => t.split("\n").filter((l) => !MEASURED.test(l) && l !== "");
	MEASURED.lastIndex = 0;
	assert.deepEqual(keep(first.text).filter((l) => !/^(minutes|route|km|ascent_m|duration_min|elevation_profile):/.test(l)),
		keep(EXISTING).filter((l) => !/^(minutes|route|km|ascent_m|duration_min|elevation_profile):/.test(l)));
	assert.ok(first.text.endsWith("---\n\nMy own text.\n"));
	assert.equal(reimport(first.text).text, first.text);
});

test("rule 10: CRLF, multi-line photos, quoting styles, comments and --- in the body are kept byte for byte", () => {
	const cases = {
		crlf: EXISTING.replace(/\n/g, "\r\n"),
		multiline: EXISTING.replace('photos: ["a.jpg"]', 'photos:\n  - "a.jpg"\n  - "b.jpg"'),
		single: EXISTING.replace('"private/gpx/Test_Ridge.gpx"', "'Test_Ridge'"),
		unquoted: EXISTING.replace('"private/gpx/Test_Ridge.gpx"', "Afternoon_hike_at_Test_Ridge.gpx"),
		comment: EXISTING.replace("km: 1", "# measured by hand once\nkm: 1"),
		rule: EXISTING + "\n---\n\nmore text\n",
	};
	for (const [name, text] of Object.entries(cases)) {
		const r = reimport(text);
		assert.equal(r.action, "update", name);
		const eol = name === "crlf" ? "\r\n" : "\n";
		// removing the measured lines from both must give identical text
		const strip = (t) =>
			t
				.split(eol)
				.filter((l) => !/^(km|ascent_m|duration_min|elevation_profile|minutes|route):/.test(l))
				.join(eol);
		assert.equal(strip(r.text), strip(text), name);
		assert.equal(reimport(r.text).text, r.text, name + " second run");
	}
});

test("rule 10: a missing measured key is added before the closing ---; minutes stay when not measured", () => {
	const r = reimport(EXISTING);
	assert.match(r.text, /route: \[[^\]]*\]\n---\n\nMy own text/);
	const withMinutes = EXISTING.replace("duration_min: 0", "duration_min: 0\nminutes: [0, 1]");
	const r2 = reimport(withMinutes, gpx(line(30, { time: () => null }), "Test Ridge", { times: false }));
	assert.match(r2.text, /minutes: \[0, 1\]\n/);
});

test("rule 11: new hike with times gets a file; without times it is skipped", () => {
	const made = importHike({ xml: gpx(line(30)), fileName: "Afternoon_hike_at_Test_Ridge.gpx", existing: [] });
	assert.equal(made.action, "create");
	assert.equal(made.file, "2020-06-15-test-ridge.md");
	assert.match(made.text, /name: "Test Ridge"\n/);
	assert.match(made.text, /park: ""\n/);
	assert.match(made.text, /gpx_path: "Test_Ridge"\n/);
	assert.match(made.text, /photos: \[\]\nfeatured: false\n---\n/);
	assert.doesNotMatch(made.text, /low_m|high_m/);
	assert.match(made.message, /park is empty/);
	const skipped = importHike({
		xml: gpx(line(30, { time: () => null }), "Bull Hill", { times: false }),
		fileName: "Bull_Hill.gpx",
		existing: [],
	});
	assert.equal(skipped.action, "skip");
	assert.match(skipped.message, /no date/);
	assert.doesNotMatch(made.text, /46\.0/, "no raw coordinates");
});

test("rule 11: a matched hike without times is updated, with duration 0 and no minutes", () => {
	const r = reimport(EXISTING, gpx(line(30, { time: () => null }), "Test Ridge", { times: false }));
	assert.equal(r.action, "update");
	assert.match(r.text, /duration_min: 0\n/);
	assert.doesNotMatch(r.text, /minutes:/);
});

test("create onto a file of another recording is refused", () => {
	const r = importHike({
		xml: gpx(line(30)),
		fileName: "Other_Name.gpx",
		existing: [{ file: "2020-06-15-test-ridge.md", text: EXISTING.replace("Test_Ridge", "Something_Else") }],
	});
	assert.equal(r.action, "conflict");
	assert.equal(r.text, null);
	assert.match(r.message, /Other_Name\.gpx: 2020-06-15-test-ridge\.md already exists and belongs to another recording; not changed/);
});

test("slugify drops apostrophes", () => {
	assert.equal(slugify("Gertrude's Nose"), "gertrudes-nose");
	assert.equal(slugify("Gertrude\u2019s Nose"), "gertrudes-nose");
});

test("drop: a 118 m spike within 4 minutes goes, the rest stays", () => {
	const spike = (i) => (i >= 60 && i <= 84 ? 118 * (1 - Math.abs(i - 72) / 12) : 0);
	const pts = hiker(200, { ele: spike });
	const out = dropImpossible(pts);
	assert.ok(out.length < 200 && out.length > 150, `kept ${out.length}`);
	assert.ok(out.every((p) => p.ele === 0), "no spike point is left");
	assert.equal(out[0], pts[0]);
	assert.equal(out[out.length - 1], pts[199]);
});

test("drop: three points 500 m away and back remove the false distance", () => {
	const truth = measure(hiker(200)).km;
	const off = 500 / 111195;
	const bad = hiker(200, { lat: (i) => 46 + i * 0.00009 + (i >= 100 && i <= 102 ? off : 0) });
	const raw = bad.slice(1).reduce((a, p, i) => a + haversineKm(bad[i], p), 0);
	assert.ok(raw > truth * 1.3, "without the rule this would be much longer");
	const km = measure(dropImpossible(bad)).km;
	assert.ok(Math.abs(km - truth) / truth < 0.01, `${km} vs ${truth}`);
	assert.equal(measure(bad).km, km, "measure applies the rule itself");
});

test("drop: the same spike without times drops nothing", () => {
	const pts = hiker(200, { ele: (i) => (i >= 60 && i <= 84 ? 118 : 0) }).map((p) => ({ ...p, time: null }));
	assert.equal(dropImpossible(pts).length, 200);
});

test("drop: a steep but walkable climb (25 m a minute for 20 minutes) is untouched", () => {
	const pts = hiker(120, { ele: (i) => (i * 10 * 25) / 60 });
	assert.equal(dropImpossible(pts).length, 120);
});

test("no heights: parsing fails", () => {
	const xml = `<gpx><trk><trkseg><trkpt lat="1" lon="1"><ele>0</ele></trkpt><trkpt lat="1.1" lon="1"/></trkseg></trk></gpx>`;
	assert.throws(() => parseGpx(xml), /no heights/);
});

test("a file with no points throws", () => {
	assert.throws(() => importHike({ xml: "<gpx></gpx>", fileName: "x.gpx", existing: [] }));
	assert.throws(() => importHike({ xml: "not xml at all <<<", fileName: "x.gpx", existing: [] }));
});

test("rule 12: command line handles missing, empty and bad input", async () => {
	const { spawnSync } = await import("node:child_process");
	const { mkdtempSync, writeFileSync, mkdirSync, readdirSync, readFileSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	const { join } = await import("node:path");
	const run = (dir, out) => spawnSync(process.execPath, ["scripts/parse-gpx.mjs", dir, out], { encoding: "utf8" });
	const tmp = mkdtempSync(join(tmpdir(), "gpx-"));
	const out = join(tmp, "out");
	mkdirSync(out);
	let r = run(join(tmp, "nope"), out);
	assert.equal(r.status, 0);
	assert.equal((r.stdout + r.stderr).trim().split("\n").length, 1, "one message");
	const dir = join(tmp, "in");
	mkdirSync(dir);
	r = run(dir, out);
	assert.equal(r.status, 0);
	writeFileSync(join(dir, "Broken.gpx"), "garbage");
	writeFileSync(join(dir, "Afternoon_hike_at_Good_One.gpx"), gpx(line(30)));
	r = run(dir, out);
	assert.equal(r.status, 1);
	assert.match(r.stdout + r.stderr, /Broken\.gpx/);
	assert.deepEqual(readdirSync(out), ["2020-06-15-test-ridge.md"]);
	// another recording with the same name and date: refused, file unchanged, exit 1
	const before = readFileSync(join(out, "2020-06-15-test-ridge.md"), "utf8");
	const dir2 = join(tmp, "in2");
	mkdirSync(dir2);
	writeFileSync(join(dir2, "Different.gpx"), gpx(line(31)));
	r = run(dir2, out);
	assert.equal(r.status, 1);
	assert.match(r.stdout + r.stderr, /already exists and belongs to another recording/);
	assert.equal(readFileSync(join(out, "2020-06-15-test-ridge.md"), "utf8"), before);
	// no heights: name printed, exit 1, the other file still imported
	const dir3 = join(tmp, "in3");
	mkdirSync(dir3);
	writeFileSync(join(dir3, "Flat.gpx"), `<gpx><trk><trkseg><trkpt lat="1" lon="1"/><trkpt lat="1.1" lon="1"/></trkseg></trk></gpx>`);
	r = run(dir3, out);
	assert.equal(r.status, 1);
	assert.match(r.stdout + r.stderr, /Flat\.gpx: no heights/);
});

// --- tests that pin the numbers in dropImpossible, the climb smoothing and the line match ---

const idx = (pts) => pts.map((p) => (p.time - T0) / 10000);

test("drop: the stretch reaches 50 m (5 points) beyond the bad run on both sides", () => {
	const spike = (i) => (i >= 60 && i <= 84 ? 118 * (1 - Math.abs(i - 72) / 12) : 0);
	const kept = idx(dropImpossible(hiker(200, { ele: spike })));
	// the bad run is points 59..85; nothing from 56 to 89 may stay, and 55 and 90 are the first to come back
	assert.deepEqual(kept.filter((k) => k >= 56 && k <= 89), []);
	assert.ok(kept.includes(54) && kept.includes(90));
});

test("drop: a bad run is marked from the point a minute earlier, not only the last point", () => {
	const spike = (i) => (i >= 60 && i <= 84 ? 118 * (1 - Math.abs(i - 72) / 12) : 0);
	const kept = idx(dropImpossible(hiker(200, { ele: spike })));
	assert.equal(kept.includes(60), false, "the foot of the climb is part of the bad run");
});

test("drop: 4 m/s is too fast and goes, 2.5 m/s stays", () => {
	const fast = hiker(120, { lat: (i) => 46 + i * 0.00036 });
	const out = dropImpossible(fast);
	assert.ok(out.length < 20, `kept ${out.length}`);
	assert.equal(dropImpossible(hiker(120, { lat: (i) => 46 + i * 0.000225 })).length, 120);
});

test("drop: one long step in a slow walk is judged over a minute, not over seconds", () => {
	// 5 m every 5 s, then one 40 m step; over 60 s that is 95 m, well under the limit
	let lat = 46;
	const pts = Array.from({ length: 100 }, (_, i) => {
		lat += (i === 50 ? 40 : 5) / 111195;
		return { lat, lon: 8, ele: 0, time: T0 + i * 5000 };
	});
	assert.equal(dropImpossible(pts).length, 100);
});

test("drop: the first and last point stay even inside a bad run", () => {
	const off = 500 / 111195;
	const start = hiker(200, { lat: (i) => 46 + i * 0.00009 + (i <= 2 ? off : 0) });
	const a = dropImpossible(start);
	assert.ok(a.length < 200);
	assert.equal(a[0], start[0]);
	const end = hiker(200, { lat: (i) => 46 + i * 0.00009 + (i >= 197 ? off : 0) });
	const b = dropImpossible(end);
	assert.ok(b.length < 200);
	assert.equal(b[b.length - 1], end[199]);
});

test("climb: noise that swings 16 m in a six-point rhythm is smoothed away", () => {
	const step = 0.01 / ((6371 * Math.PI) / 180);
	const noise = [8, 8, 8, -8, -8, -8];
	const pts = Array.from({ length: 301 }, (_, i) => ({ lat: 46 + i * step, lon: 8, ele: noise[i % 6], time: null }));
	assert.equal(measure(pts).ascent_m, 0);
});

test("rule 10: a line is matched by its key and colon at the start, nothing else", () => {
	const base = `---
name: "N"
# km: 3
km_total: 7
route_name: x
gpx_path: "Test_Ridge"
%KM%photos: []
featured: false
---
body
`;
	const check = (text) => {
		const r = reimport(text).text;
		for (const l of ["# km: 3", "km_total: 7", "route_name: x"]) assert.ok(r.includes(l + "\n"), l);
		assert.equal(r.match(/^km:/gm).length, 1);
		assert.equal(r.match(/^route:/gm).length, 1);
		assert.ok(!/^km: 1$/m.test(r), "the old km value is replaced");
	};
	check(base.replace("%KM%", ""));
	check(base.replace("%KM%", "km: 1\n"));
});
