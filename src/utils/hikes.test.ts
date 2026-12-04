import assert from "node:assert/strict";
import test from "node:test";
import { clock, fractionAt, linePath, points, valueAt, walked } from "./hikes.ts";

test("valueAt reads a straight line between neighbours", () => {
	assert.equal(valueAt([10, 20, 40], 0), 10);
	assert.equal(valueAt([10, 20, 40], 0.375), 17.5);
	assert.equal(valueAt([10, 20, 40], 0.5), 20);
	assert.equal(valueAt([10, 20, 40], 0.75), 30);
	assert.equal(valueAt([10, 20, 40], 1), 40);
});

test("fractionAt finds the walker by the clock", () => {
	// Half the way in the first 10 minutes, the rest in 30.
	assert.equal(fractionAt([0, 10, 40], 0), 0);
	assert.equal(fractionAt([0, 10, 40], 5), 0.25);
	assert.equal(fractionAt([0, 10, 40], 10), 0.5);
	assert.equal(fractionAt([0, 10, 40], 25), 0.75);
});

test("fractionAt stops at the end of the hike", () => {
	assert.equal(fractionAt([0, 10, 40], 40), 1);
	assert.equal(fractionAt([0, 10, 40], 99), 1);
});

test("fractionAt copes with two places reached at the same minute", () => {
	assert.equal(fractionAt([0, 5, 5, 10], 5), 2 / 3);
	assert.equal(fractionAt([0, 0, 10], 0), 0.5);
});

test("points reads the numbers of a path back", () => {
	assert.deepEqual(points("M0 8L10.5 3L20 -1"), [
		[0, 8],
		[10.5, 3],
		[20, -1],
	]);
});

test("linePath moves to the first place and draws to the others", () => {
	const line: [number, number][] = [
		[0, 8],
		[10.5, 3],
	];
	assert.equal(linePath(line), "M0 8L10.5 3");
});

test("walked gives the part behind the walker and where the walker is", () => {
	const line: [number, number][] = [
		[0, 0],
		[10, 0],
		[10, 10],
	];
	assert.deepEqual(walked(line, 0.75), {
		at: [10, 5],
		done: [
			[0, 0],
			[10, 0],
			[10, 5],
		],
	});
	assert.deepEqual(walked(line, 0.625).done, [
		[0, 0],
		[10, 0],
		[10, 2.5],
	]);
	assert.deepEqual(walked(line, 0).at, [0, 0]);
	assert.deepEqual(walked(line, 1), { at: [10, 10], done: line });
});

test("clock says hours and minutes, never split over two lines", () => {
	assert.equal(clock(0), "0\u00a0min");
	assert.equal(clock(42.4), "42\u00a0min");
	assert.equal(clock(60), "1\u00a0h");
	assert.equal(clock(165), "2\u00a0h\u00a045\u00a0min");
	assert.equal(clock(119.8), "2\u00a0h");
});
