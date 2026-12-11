// Typed wrappers over the Lua backend. Lua returns JSON strings; Millennium may hand
// them over already parsed, so both forms are accepted.

import { MOTIONS, type Motion } from '../core/assets';

export interface Fail {
	ok: false;
	error: string;
	status?: number;
	detail?: string;
}

export type Result<T> = ({ ok: true; error?: undefined } & T) | Fail;

export interface SgdbGame {
	id: number;
	name: string;
	year?: string;
	verified?: boolean;
}

export interface SgdbImage {
	id: number;
	url: string;
	thumb: string;
	width: number;
	height: number;
	style: string;
	mime: string;
	nsfw: boolean;
	humor: boolean;
	score: number;
	upvotes: number;
	downvotes: number;
	author?: string;
}

export interface IconEntry {
	v: number;
	kind: 'game' | 'shortcut';
	/** Deep mode: Steam's files replaced for this game. */
	deep?: { icon_hash?: string; clienticon?: string };
}

export interface ImagePage {
	images: SgdbImage[];
	page: number;
	total: number;
	limit: number;
	/** Images on the page before removed ones were left out; 0 past the end. */
	count: number;
}

export interface Settings {
	hasKey: boolean;
	keyHint?: string;
	language: 'auto' | 'ru' | 'en';
	nsfw: boolean;
	humor: boolean;
	/** Still images, animated ones or both. */
	motion: Motion;
	deepIcons: boolean;
	games: Record<string, SgdbGame>;
	/** Games left out of bulk operations (appid → true). */
	skip: Record<string, boolean>;
}

async function call<T>(promise: Promise<unknown>): Promise<T> {
	try {
		const value = await promise;
		return (typeof value === 'string' ? JSON.parse(value) : value) as T;
	} catch (e) {
		console.error('[Quick SteamGrid] backend call failed', e);
		return { ok: false, error: 'backend', detail: String(e) } as T;
	}
}

/** Lua encodes an empty table as {} rather than []. */
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? v : []);

export const api = {
	checkKey: (key: string) => call<Result<{}>>(backend.sgdb_check_key(key)),

	gameForSteam: (appid: number) => call<Result<{ game: SgdbGame }>>(backend.sgdb_game_for_steam(appid)),

	async search(term: string): Promise<Result<{ games: SgdbGame[] }>> {
		const r = await call<Result<{ games: SgdbGame[] }>>(backend.sgdb_search(term));
		return r.ok ? { ...r, games: list<SgdbGame>(r.games) } : r;
	},

	async images(endpoint: string, gameId: number, params: Record<string, string>, page: number): Promise<Result<ImagePage>> {
		const r = await call<Result<ImagePage>>(backend.sgdb_images(endpoint, gameId, JSON.stringify(params), page));
		if (!r.ok) return r;
		const images = list<SgdbImage>(r.images);
		return { ...r, images, total: Number(r.total) || 0, count: r.count === undefined ? images.length : Number(r.count) || 0 };
	},

	/** How many images there really are (`total` also counts removed ones, and each size of an .ico). */
	countImages: (endpoint: string, gameId: number, params: Record<string, string>) =>
		call<Result<{ available: number; removed: number }>>(backend.sgdb_count(endpoint, gameId, JSON.stringify(params))),

	async settings(): Promise<Settings> {
		const s = await call<Settings & { ok?: false }>(backend.settings_get());
		const obj = <T>(v: unknown): Record<string, T> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, T>) : {});
		return {
			hasKey: !!s?.hasKey,
			keyHint: s?.keyHint,
			language: s?.language ?? 'auto',
			nsfw: !!s?.nsfw,
			humor: !!s?.humor,
			motion: MOTIONS.includes(s?.motion as Motion) ? s.motion : 'static',
			deepIcons: !!s?.deepIcons,
			games: obj<SgdbGame>(s?.games),
			skip: obj<boolean>(s?.skip),
		};
	},

	setSetting: (name: string, value: unknown) => call<Result<{ settings: Settings }>>(backend.settings_set(name, JSON.stringify(value))),

	async icons(): Promise<Result<{ icons: Record<string, IconEntry> }>> {
		const r = await call<Result<{ icons: Record<string, IconEntry> }>>(backend.icons_get());
		return r.ok ? { ...r, icons: r.icons && typeof r.icons === 'object' && !Array.isArray(r.icons) ? r.icons : {} } : r;
	},

	/** Shortcuts with a custom icon: appid → its .ico and whether shortcuts.vdf points at it. */
	async shortcutIcons(account: string): Promise<Record<string, { path: string; pointed: boolean }>> {
		const r = await call<Result<{ shortcuts: Record<string, { path: string; pointed: boolean }> }>>(backend.icons_shortcuts(account));
		return r.ok && r.shortcuts && !Array.isArray(r.shortcuts) ? r.shortcuts : {};
	},

	setGameIcon: (account: string, appid: number, pngB64: string) => call<Result<{ v: number }>>(backend.icon_set_game(account, appid, pngB64)),

	setShortcutIcon: (account: string, appid: number, icoB64: string) =>
		call<Result<{ v: number; path: string }>>(backend.icon_set_shortcut(account, appid, icoB64)),

	resetIcon: (account: string, appid: number) => call<Result<{ restore?: string; ico?: string }>>(backend.icon_reset(account, appid)),

	/** Steam data SteamGridDB keeps for a Steam game: icon hashes, logo position. */
	steamMeta: (appid: number) => call<Result<{ clienticon?: string; icon?: string; logo_position?: string }>>(backend.sgdb_steam_meta(appid)),

	deepApply: (appid: number, iconHash: string, clienticon: string, pngB64: string, icoB64: string) =>
		call<Result<{ placed: number }>>(backend.icon_deep_apply(appid, iconHash, clienticon, pngB64, icoB64)),

	deepOff: (appid: number) => call<Result<{}>>(backend.icon_deep_off(appid)),

	setGame: (appid: number, game: SgdbGame | null) => call<Result<{}>>(backend.settings_set_game(appid, JSON.stringify(game ? { id: game.id, name: game.name } : null))),

	setSkip: (appid: number, skip: boolean) => call<Result<{}>>(backend.settings_set_skip(appid, skip)),

	// Official artwork
	originalsSteam: (appid: number) => call<Result<RawOriginals>>(backend.originals_steam(appid)),
	/** Which library assets Steam has for each game (appid → URLs; absent: none). */
	async storeAssets(appids: number[]): Promise<Record<string, { capsule?: string; header?: string; hero?: string }>> {
		const r = await call<Result<{ assets: Record<string, { capsule?: string; header?: string; hero?: string }> }>>(backend.steam_store_assets(appids.join(',')));
		return r.ok && r.assets && !Array.isArray(r.assets) ? r.assets : {};
	},
	originalsGog: (platform: string, id: string) => call<Result<RawOriginals>>(backend.originals_gog(platform, id)),
	steamAppidOf: (gameId: number) => call<Result<{ appid: number }>>(backend.originals_steam_appid(gameId)),
	shortcutInfo: (account: string, appid: number) => call<Result<{ exe: string; launch: string; icon: string; name: string }>>(backend.shortcut_info(account, appid)),

	/** The best SteamGridDB image for many Steam games at once: appid → image. */
	async bestForSteam(endpoint: string, appids: number[], params: Record<string, string>): Promise<Result<{ best: Record<string, SgdbImage> }>> {
		const r = await call<Result<{ best: Record<string, SgdbImage> }>>(backend.sgdb_best_steam(endpoint, appids.join(','), JSON.stringify(params)));
		return r.ok ? { ...r, best: r.best && !Array.isArray(r.best) ? r.best : {} } : r;
	},

	// History
	historyBackup: (account: string, appid: number, type: number, run: string) => call<Result<{ id: string }>>(backend.history_backup(account, appid, type, run)),
	async historyList(appid: number, run = ''): Promise<HistoryEntry[]> {
		const r = await call<Result<{ entries: HistoryEntry[] }>>(backend.history_list(appid, run));
		return r.ok ? list<HistoryEntry>(r.entries) : [];
	},
	historyTake: (id: string) => call<Result<{ entry: HistoryEntry; file?: Prepared | Fail }>>(backend.history_take(id)),
	historyClear: () => call<Result<{}>>(backend.history_clear()),

	// Data
	dataExport: (account: string) => call<Result<{ path: string; name: string; files: number }>>(backend.data_export(account)),
	async dataExports(): Promise<{ exports: string[]; folder: string }> {
		const r = await call<Result<{ exports: string[]; folder: string }>>(backend.data_exports());
		return r.ok ? { exports: list<string>(r.exports), folder: r.folder } : { exports: [], folder: '' };
	},
	dataImport: (account: string, name: string) => call<Result<{ files: number }>>(backend.data_import(account, name)),
	cleanCache: () => call<Result<{ removed: number }>>(backend.data_clean_cache()),
};

/** A file the backend serves in base64 chunks. */
export interface Prepared {
	ok: true;
	error?: undefined;
	id: string;
	size: number;
	mime: string;
	chunks: number;
}

export interface HistoryEntry {
	id: string;
	appid: number;
	/** Steam asset type 0–3, or 4 for the icon. */
	type: number;
	/** Unix seconds. */
	at: number;
	/** Set when a custom file was there before (it is kept for undo). */
	ext?: string;
	run?: string;
}

/** What the backend finds as official artwork (URLs). */
export interface RawOriginals {
	source: 'steam' | 'gog';
	capsule?: string;
	header?: string;
	hero?: string;
	logo?: string;
	icon?: string;
	logo_position?: { pinnedPosition: string; nWidthPct: number; nHeightPct: number };
}

/** Reads a prepared file in chunks; frees it in the backend afterwards. */
export async function readPrepared(prep: Prepared): Promise<{ b64: string; mime: string }> {
	try {
		const parts: string[] = [];
		for (let i = 0; i < prep.chunks; i++) {
			const chunk = String(await backend.image_chunk(prep.id, i));
			if (!chunk.startsWith('b64:')) throw new Error('chunk_failed');
			parts.push(chunk.slice(4));
		}
		return { b64: parts.join(''), mime: prep.mime };
	} finally {
		backend.image_release(prep.id).catch(() => undefined);
	}
}

/**
 * An image as base64 and MIME type: data: URLs (local files) are read here,
 * everything else is downloaded by the backend (CDNs refuse the Steam UI).
 */
export async function downloadImage(url: string): Promise<{ b64: string; mime: string }> {
	const data = /^data:([^;,]+);base64,(.*)$/s.exec(url);
	if (data) return { b64: data[2], mime: data[1] };
	const prep = await call<Prepared | Fail>(backend.image_prepare(url));
	if (!prep.ok) throw new Error(prep.error ?? 'backend');
	return readPrepared(prep);
}
