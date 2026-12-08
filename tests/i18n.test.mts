import assert from 'node:assert/strict';
import { test } from 'node:test';
import { en } from '../frontend/i18n/en.ts';
import { ru } from '../frontend/i18n/ru.ts';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('Russian has exactly the English keys', () => {
	assert.deepEqual(Object.keys(ru).sort(), Object.keys(en).sort());
});

test('translations keep the same placeholders', () => {
	for (const [key, text] of Object.entries(en)) {
		assert.deepEqual(placeholders(ru[key as keyof typeof en]), placeholders(text), key);
	}
});

test('no empty strings', () => {
	for (const [key, text] of [...Object.entries(en), ...Object.entries(ru)]) assert.ok(text.trim(), key);
});
