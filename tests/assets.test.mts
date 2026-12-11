import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASSETS, DEFAULT_FILTERS, assetDef, isVideo, searchParams, sizeLabel } from '../frontend/core/assets.ts';

test('covers and wide covers share the grids endpoint but never mix sizes', () => {
	const cover = searchParams(assetDef('capsule'), DEFAULT_FILTERS);
	const wide = searchParams(assetDef('header'), DEFAULT_FILTERS);
	assert.equal(cover.dimensions, '600x900,342x482,660x930');
	assert.equal(wide.dimensions, '920x430,460x215');
});

test('a chosen size and style are sent as is', () => {
	const p = searchParams(assetDef('capsule'), { ...DEFAULT_FILTERS, style: 'material', dimension: '342x482' });
	assert.equal(p.styles, 'material');
	assert.equal(p.dimensions, '342x482');
});

test('square grids are offered for both covers but only on request', () => {
	for (const kind of ['capsule', 'header'] as const) {
		assert.ok(!searchParams(assetDef(kind), DEFAULT_FILTERS).dimensions.includes('512x512'));
		assert.equal(searchParams(assetDef(kind), { ...DEFAULT_FILTERS, dimension: '512x512' }).dimensions, '512x512');
	}
});

test('icon sizes are single numbers, as SteamGridDB wants them', () => {
	const sizes = assetDef('icon').dimensions.slice(1);
	assert.equal(sizes.length, 37);
	assert.ok(sizes.every((s) => /^\d+$/.test(s)));
	assert.equal(searchParams(assetDef('icon'), { ...DEFAULT_FILTERS, dimension: '256' }).dimensions, '256');
	assert.deepEqual(['256', '600x900'].map(sizeLabel), ['256×256', '600×900']);
});

test('a style or size of another type is ignored', () => {
	const p = searchParams(assetDef('hero'), { ...DEFAULT_FILTERS, style: 'white_logo', dimension: '600x900' });
	assert.equal(p.styles, undefined);
	assert.equal(p.dimensions, undefined);
});

test('adult, humor and epilepsy-risk images are off unless asked for', () => {
	const off = searchParams(assetDef('logo'), DEFAULT_FILTERS);
	assert.deepEqual([off.nsfw, off.humor, off.epilepsy, off.types], ['false', 'false', 'false', 'static']);
	const on = searchParams(assetDef('logo'), { ...DEFAULT_FILTERS, nsfw: true, humor: true, epilepsy: true });
	assert.deepEqual([on.nsfw, on.humor, on.epilepsy], ['any', 'any', 'any']);
});

test('still, all or animated images; icons are always still', () => {
	const types = (kind: 'hero' | 'icon', motion: 'static' | 'all' | 'animated') => searchParams(assetDef(kind), { ...DEFAULT_FILTERS, motion }).types;
	assert.deepEqual([types('hero', 'static'), types('hero', 'all'), types('hero', 'animated')], ['static', 'static,animated', 'animated']);
	assert.deepEqual([types('icon', 'all'), types('icon', 'animated')], ['static', 'static']);
});

test('a video thumbnail is told from a picture', () => {
	assert.deepEqual(['https://x/a.webm', 'https://x/a.webm?1', 'https://x/a.webp', 'data:image/png;base64,webm'].map(isVideo), [true, true, false, false]);
});

test('logos ask only for formats with transparency', () => {
	assert.equal(searchParams(assetDef('logo'), DEFAULT_FILTERS).mimes, 'image/png,image/webp');
});

test('Steam asset types match ELibraryAssetType', () => {
	assert.deepEqual(
		ASSETS.map((a) => [a.kind, a.type]),
		[
			['capsule', 0],
			['header', 3],
			['hero', 1],
			['logo', 2],
			['icon', 4],
		],
	);
});

test('icons accept PNG and real .ico files', () => {
	assert.equal(searchParams(assetDef('icon'), DEFAULT_FILTERS).mimes, 'image/png,image/vnd.microsoft.icon');
});
