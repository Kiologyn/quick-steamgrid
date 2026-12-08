// Typed wrappers over the Lua backend. Lua returns JSON strings; Millennium may hand
// them over already parsed, so both forms are accepted.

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
}

export interface Settings {
	hasKey: boolean;
	keyHint?: string;
	language: 'auto' | 'ru' | 'en';
	nsfw: boolean;
	humor: boolean;
	deepIcons: boolean;
	games: Record<string, SgdbGame>;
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
		return r.ok ? { ...r, images: list<SgdbImage>(r.images), total: Number(r.total) || 0 } : r;
	},

	async settings(): Promise<Settings> {
		const s = await call<Settings & { ok?: false }>(backend.settings_get());
		const games = s && typeof s.games === 'object' && !Array.isArray(s.games) ? s.games : {};
		return { hasKey: !!s?.hasKey, keyHint: s?.keyHint, language: s?.language ?? 'auto', nsfw: !!s?.nsfw, humor: !!s?.humor, deepIcons: !!s?.deepIcons, games };
	},

	setSetting: (name: string, value: unknown) => call<Result<{ settings: Settings }>>(backend.settings_set(name, JSON.stringify(value))),

	async icons(): Promise<Result<{ icons: Record<string, IconEntry> }>> {
		const r = await call<Result<{ icons: Record<string, IconEntry> }>>(backend.icons_get());
		return r.ok ? { ...r, icons: r.icons && typeof r.icons === 'object' && !Array.isArray(r.icons) ? r.icons : {} } : r;
	},

	setGameIcon: (account: string, appid: number, pngB64: string) => call<Result<{ v: number }>>(backend.icon_set_game(account, appid, pngB64)),

	setShortcutIcon: (account: string, appid: number, icoB64: string) =>
		call<Result<{ v: number; path: string }>>(backend.icon_set_shortcut(account, appid, icoB64)),

	resetIcon: (account: string, appid: number) => call<Result<{ restore?: string }>>(backend.icon_reset(account, appid)),

	/** Steam data SteamGridDB keeps for a Steam game: icon hashes, logo position. */
	steamMeta: (appid: number) => call<Result<{ clienticon?: string; icon?: string; logo_position?: string }>>(backend.sgdb_steam_meta(appid)),

	deepApply: (appid: number, iconHash: string, clienticon: string, pngB64: string, icoB64: string) =>
		call<Result<{ placed: number }>>(backend.icon_deep_apply(appid, iconHash, clienticon, pngB64, icoB64)),

	deepOff: (appid: number) => call<Result<{}>>(backend.icon_deep_off(appid)),

	setGame: (appid: number, game: SgdbGame | null) => call<Result<{}>>(backend.settings_set_game(appid, JSON.stringify(game ? { id: game.id, name: game.name } : null))),
};

/** Downloads an image through the backend and returns its base64 and MIME type. */
export async function downloadImage(url: string): Promise<{ b64: string; mime: string }> {
	const prep = await call<Result<{ id: string; size: number; mime: string; chunks: number }>>(backend.image_prepare(url));
	if (!prep.ok) throw new Error(prep.error ?? 'backend');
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
