import { api, type RawOriginals } from '../sgdb/api';
import { isShortcut } from '../steam/app';
import { accountId } from '../steam/icons';
import type { LogoPosition } from '../steam/logo';
import type { AssetKind } from './assets';
import { parseLauncher } from './launchers';

// Official artwork of a game.
// Steam games: Steam's library assets are already the default, so only the icon is
// interesting (the large .ico instead of the 32 px one).
// Shortcuts: the game's Steam artwork when SteamGridDB links it to Steam, otherwise
// GOG GamesDB by the store the shortcut launches (Epic, GOG, EA, Ubisoft, Battle.net).

export interface Original {
	url: string;
	source: 'steam' | 'gog';
	/** Logos: where Steam places it over the background. */
	logoPosition?: LogoPosition;
}

export type Originals = Partial<Record<AssetKind, Original>>;

const KINDS: AssetKind[] = ['capsule', 'header', 'hero', 'logo', 'icon'];

function convert(raw: RawOriginals): Originals {
	const out: Originals = {};
	for (const kind of KINDS) {
		const url = raw[kind];
		if (typeof url === 'string' && url) out[kind] = { url, source: raw.source };
	}
	if (out.logo && raw.logo_position) out.logo.logoPosition = raw.logo_position as LogoPosition;
	return out;
}

async function forShortcut(appid: number, sgdbGameId?: number): Promise<Originals> {
	let found: Originals = {};
	if (sgdbGameId) {
		const link = await api.steamAppidOf(sgdbGameId);
		if (link.ok && link.appid) {
			const r = await api.originalsSteam(link.appid);
			if (r.ok) found = convert(r);
		}
	}
	const info = await api.shortcutInfo(accountId(), appid);
	const game = info.ok ? parseLauncher(info.exe, info.launch) : null;
	if (game) {
		const r = game.platform === 'steam' ? await api.originalsSteam(Number(game.id)) : await api.originalsGog(game.platform, game.id);
		// Steam first, the launcher's data fills the gaps.
		if (r.ok) found = { ...convert(r), ...found };
	}
	return found;
}

async function forSteamGame(appid: number): Promise<Originals> {
	const r = await api.originalsSteam(appid);
	if (!r.ok) return {};
	const all = convert(r);
	// Only a .ico is better than what Steam shows (its 32 px jpg).
	return all.icon?.url.endsWith('.ico') ? { icon: all.icon } : {};
}

const cache = new Map<string, Promise<Originals>>();

export function findOriginals(appid: number, sgdbGameId?: number): Promise<Originals> {
	const key = `${appid}:${sgdbGameId ?? ''}`;
	if (!cache.has(key)) {
		const p = (isShortcut(appid) ? forShortcut(appid, sgdbGameId) : forSteamGame(appid)).catch((e) => {
			console.warn('[Quick SteamGrid] originals not found', e);
			cache.delete(key);
			return {};
		});
		cache.set(key, p);
	}
	return cache.get(key)!;
}
