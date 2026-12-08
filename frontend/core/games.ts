import { api, type SgdbGame } from '../sgdb/api';
import { appName, isShortcut } from '../steam/app';
import { saveGame, savedGame } from './settings';

export type GameLookup = { ok: true; game: SgdbGame; error?: undefined } | { ok: false; error: string };

/**
 * The SteamGridDB game of an app: the user's choice, else by Steam ID, else the
 * best match for its name. error "pick" means the user has to choose.
 */
export async function resolveGame(appid: number, remember = false): Promise<GameLookup> {
	const saved = savedGame(appid);
	if (saved) return { ok: true, game: saved };
	if (!isShortcut(appid)) {
		const r = await api.gameForSteam(appid);
		if (r.ok) return { ok: true, game: r.game };
		if (r.error !== 'not_found') return { ok: false, error: r.error };
	}
	const s = await api.search(appName(appid));
	if (!s.ok) return { ok: false, error: s.error };
	if (!s.games.length) return { ok: false, error: 'pick' };
	if (remember) await saveGame(appid, s.games[0]);
	return { ok: true, game: s.games[0] };
}
