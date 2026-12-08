import { SHORTCUT_APP_TYPE, appStore } from './app';

// The user's library: games and collections. Steam internals, so every access is guarded.

const GAME_APP_TYPE = 1;

export interface LibraryApp {
	appid: number;
	name: string;
	shortcut: boolean;
}

const isGame = (a: any) => a && (a.app_type === GAME_APP_TYPE || a.app_type === SHORTCUT_APP_TYPE);

function toApp(a: any): LibraryApp {
	return { appid: a.appid, name: String(a.display_name ?? a.appid).trim(), shortcut: a.app_type === SHORTCUT_APP_TYPE };
}

/** All games and shortcuts in the library (not tools, soundtracks or hidden apps). */
export function libraryGames(): LibraryApp[] {
	let all: any[] = [];
	try {
		all = (window as any).collectionStore?.allAppsCollection?.allApps ?? [];
	} catch {
		// collections not loaded yet
	}
	if (!Array.isArray(all) || !all.length) all = appStore()?.allApps ?? [];
	return all.filter(isGame).map(toApp).sort((a, b) => a.name.localeCompare(b.name));
}

export interface LibraryCollection {
	id: string;
	name: string;
	apps: () => LibraryApp[];
}

export function userCollections(): LibraryCollection[] {
	try {
		const list: any[] = (window as any).collectionStore?.userCollections ?? [];
		return list.map((c) => ({
			id: String(c.id),
			name: String(c.displayName ?? c.id),
			apps: () => (c.allApps ?? []).filter(isGame).map(toApp),
		}));
	} catch {
		return [];
	}
}
