import assert from "node:assert/strict";
import test from "node:test";
import { isoWeek } from "./week.ts";

const day = (iso: string) => new Date(`${iso}T12:00:00Z`);

test("isoWeek gives the week a day belongs to", () => {
	assert.equal(isoWeek(day("2026-11-30")), "2026-W49"); // a Monday
	assert.equal(isoWeek(new Date("2026-12-03")), "2026-W49"); // a Thursday, at midnight
	assert.equal(isoWeek(day("2026-12-04")), "2026-W49");
	assert.equal(isoWeek(day("2026-12-06")), "2026-W49"); // a Sunday
	assert.equal(isoWeek(day("2026-12-07")), "2026-W50");
});

test("isoWeek at the turn of a year: the week belongs to the year its Thursday is in", () => {
	assert.equal(isoWeek(day("2027-01-03")), "2026-W53");
	assert.equal(isoWeek(day("2027-01-04")), "2027-W01");
	assert.equal(isoWeek(day("2024-12-30")), "2025-W01");
});
