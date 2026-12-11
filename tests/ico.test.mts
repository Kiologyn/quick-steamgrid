import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base64ToBytes, buildIco, bytesToBase64, fitSquare, largestPng } from '../frontend/core/ico.ts';

const png = (n: number, fill: number) => new Uint8Array(n).fill(fill);

test('ico header and directory point at each PNG frame', () => {
	const frames = [
		{ size: 256, png: png(10, 1) },
		{ size: 32, png: png(4, 2) },
	];
	const ico = buildIco(frames);
	const v = new DataView(ico.buffer);
	assert.deepEqual([v.getUint16(0, true), v.getUint16(2, true), v.getUint16(4, true)], [0, 1, 2]);
	// 256 is written as 0
	assert.deepEqual([ico[6], ico[7], v.getUint16(10, true), v.getUint16(12, true)], [0, 0, 1, 32]);
	assert.deepEqual([ico[22], ico[23]], [32, 32]);
	const header = 6 + 16 * 2;
	assert.deepEqual([v.getUint32(14, true), v.getUint32(18, true)], [10, header]);
	assert.deepEqual([v.getUint32(30, true), v.getUint32(34, true)], [4, header + 10]);
	assert.equal(ico.length, header + 14);
	assert.deepEqual([...ico.subarray(header + 10)], [2, 2, 2, 2]);
});

test('the largest PNG is taken out of an ico, by its real size', () => {
	// Signature, IHDR length and name, then the width.
	const real = (width: number, length: number) => {
		const b = new Uint8Array(length);
		const v = new DataView(b.buffer);
		v.setUint32(0, 0x89504e47);
		v.setUint32(16, width);
		return b;
	};
	const big = real(1024, 60); // listed as 256, like SteamGridDB icon 39117
	const bmp = png(40, 7);
	const ico = buildIco([
		{ size: 48, png: real(48, 30) },
		{ size: 256, png: big },
		{ size: 32, png: bmp },
	]);
	assert.deepEqual(largestPng(ico), big);
	assert.equal(largestPng(buildIco([{ size: 32, png: bmp }])), null);
	assert.equal(largestPng(ico.subarray(0, 60)), null); // cut off
	assert.equal(largestPng(real(16, 30)), null); // not an ico
});

test('base64 round trip, larger than one encoding block', () => {
	const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 7) % 256);
	assert.deepEqual(base64ToBytes(bytesToBase64(bytes)), bytes);
	assert.equal(bytesToBase64(bytes), Buffer.from(bytes).toString('base64'));
});

test('a wide image fits the square whole and centred', () => {
	assert.deepEqual(fitSquare(400, 100, 256), { x: 0, y: 96, w: 256, h: 64 });
	assert.deepEqual(fitSquare(100, 100, 32), { x: 0, y: 0, w: 32, h: 32 });
	assert.deepEqual(fitSquare(50, 200, 64), { x: 24, y: 0, w: 16, h: 64 });
});
