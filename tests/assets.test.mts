import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASSETS, DEFAULT_FILTERS, assetDef, searchParams } from '../frontend/core/assets.ts';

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

test('a style or size of another type is ignored', () => {
	const p = searchParams(assetDef('hero'), { ...DEFAULT_FILTERS, style: 'white_logo', dimension: '600x900' });
	assert.equal(p.styles, undefined);
	assert.equal(p.dimensions, undefined);
});

test('adult and humor images are off unless asked for', () => {
	const off = searchParams(assetDef('logo'), DEFAULT_FILTERS);
	assert.deepEqual([off.nsfw, off.humor, off.epilepsy, off.types], ['false', 'false', 'false', 'static']);
	const on = searchParams(assetDef('logo'), { ...DEFAULT_FILTERS, nsfw: true, humor: true });
	assert.deepEqual([on.nsfw, on.humor], ['any', 'any']);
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
