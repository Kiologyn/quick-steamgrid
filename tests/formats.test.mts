import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAnimatedWebp } from '../frontend/core/formats.ts';

const webp = (chunk: string, flags: number) => {
	const b = Buffer.alloc(64);
	b.write('RIFF', 0, 'latin1');
	b.write('WEBP' + chunk, 8, 'latin1');
	b[20] = flags;
	return b.toString('base64');
};

test('only a WebP with the animation flag counts as animated', () => {
	assert.equal(isAnimatedWebp(webp('VP8X', 0x02)), true);
	assert.equal(isAnimatedWebp(webp('VP8X', 0x12)), true); // with transparency
	assert.equal(isAnimatedWebp(webp('VP8X', 0x10)), false);
	assert.equal(isAnimatedWebp(webp('VP8 ', 0x02)), false);
	assert.equal(isAnimatedWebp(Buffer.alloc(64, 0xff).toString('base64')), false);
});
