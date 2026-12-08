import { useSyncExternalStore } from 'react';
import { steamLanguage } from '../steam/app';
import { en, type Key } from './en';
import { ru } from './ru';

export type { Key };
export type Language = 'auto' | 'ru' | 'en';

const dicts: Record<'ru' | 'en', Record<Key, string>> = { ru, en };

let setting: Language = 'auto';
const listeners = new Set<() => void>();

function current(): 'ru' | 'en' {
	return setting === 'auto' ? (steamLanguage() as 'ru' | 'en') : setting;
}

export function setLanguage(lang: Language) {
	if (lang === setting) return;
	setting = lang;
	listeners.forEach((l) => l());
}

/** Translates a key and fills {placeholders}. */
export function t(key: Key, vars?: Record<string, string | number>): string {
	let s: string = dicts[current()][key] ?? en[key] ?? key;
	if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
	return s;
}

/** Re-renders the component when the language changes. */
export function useLanguage() {
	return useSyncExternalStore(
		(cb) => (listeners.add(cb), () => listeners.delete(cb)),
		current,
	);
}
