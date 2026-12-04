// The maths behind the hikes on /now. A hike is a list of places at even distances along the trail;
// a fraction (0 to 1) says how far along the walker is.

export type Point = [x: number, y: number];

/** The value at a fraction of a list, on a straight line between neighbours. */
export function valueAt(values: number[], f: number): number {
	const at = f * (values.length - 1);
	const i = Math.floor(at);
	const from = values[i] ?? 0;
	return from + ((values[i + 1] ?? from) - from) * (at - i);
}

/** How far along the walker is, from the minutes at which each place was reached. */
export function fractionAt(minutes: number[], now: number): number {
	// The last place reached by now, so a walker never waits at a place that took no time.
	const i = minutes.findLastIndex((m) => m <= now);
	const here = minutes[i] ?? 0;
	const next = minutes[i + 1];
	if (next === undefined) return 1;
	return (i + (now - here) / (next - here)) / (minutes.length - 1);
}

export const linePath = (line: Point[]): string => line.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`).join("");

export const points = (path: string): Point[] =>
	[...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

/** The part of a line behind the walker, and the walker's place on it. */
export function walked(line: Point[], f: number): { at: Point; done: Point[] } {
	const at: Point = [valueAt(line.map((p) => p[0]), f), valueAt(line.map((p) => p[1]), f)];
	const done = line.slice(0, Math.ceil(f * (line.length - 1)));
	return { at, done: [...done, at] };
}

/** 165 -> "2 h 45 min", with no-break spaces */
export function clock(minutes: number): string {
	const m = Math.round(minutes);
	const parts = [m >= 60 && `${Math.floor(m / 60)} h`, (m % 60 > 0 || m < 60) && `${m % 60} min`];
	return parts.filter(Boolean).join(" ").replaceAll(" ", "\u00a0");
}
