import { useEffect, useSyncExternalStore } from 'react';
import { setLanguage } from '../i18n';
import { api, type Settings, type SgdbGame } from '../sgdb/api';

// One copy of the settings for every window; loaded from the backend once, then kept in sync.

let state: Settings | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: Settings) {
	state = next;
	setLanguage(next.language);
	listeners.forEach((l) => l());
}

export function loadSettings(force = false): Promise<void> {
	if (!loading || force) loading = api.settings().then(publish);
	return loading;
}

export function useSettings(): Settings | null {
	useEffect(() => void loadSettings(), []);
	return useSyncExternalStore(
		(cb) => (listeners.add(cb), () => listeners.delete(cb)),
		() => state,
	);
}

/** The settings outside React (null until loaded). */
export const currentSettings = () => state;

export async function saveSetting(name: 'sgdbKey' | 'language' | 'nsfw' | 'humor' | 'deepIcons', value: unknown) {
	const r = await api.setSetting(name, value);
	if (r.ok) publish({ ...r.settings, games: state?.games ?? {} });
	return r;
}

export function savedGame(appid: number): SgdbGame | null {
	return state?.games[String(appid)] ?? null;
}

export async function saveGame(appid: number, game: SgdbGame | null) {
	await api.setGame(appid, game);
	if (!state) return;
	const games = { ...state.games };
	if (game) games[String(appid)] = { id: game.id, name: game.name };
	else delete games[String(appid)];
	publish({ ...state, games });
}
