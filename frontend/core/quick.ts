import { appName, isShortcut } from '../steam/app';
import { ALL_KINDS, applyOriginals, newRunId } from './actions';
import type { AssetKind } from './assets';
import { applyBulk, planBulk, type BulkMode } from './bulk';
import { currentSettings } from './settings';

// The one-click actions of the context menu and the artwork window: both do the same.

/** Finds and applies the best image per type: official first, then SteamGridDB. */
async function fillKinds(appid: number, kinds: AssetKind[], mode: BulkMode, run: string): Promise<AssetKind[]> {
	if (!kinds.length) return [];
	const s = currentSettings();
	const app = { appid, name: appName(appid), shortcut: isShortcut(appid) };
	const rows = await planBulk([app], { kinds, mode, sources: ['original', 'sgdb'], nsfw: !!s?.nsfw, humor: !!s?.humor, motion: s?.motion ?? 'static', hasKey: !!s?.hasKey }, () => {});
	await applyBulk(rows, run, { paused: false, stopped: false }, () => {});
	return Object.keys(rows[0]?.picks ?? {}) as AssetKind[];
}

/**
 * The official artwork, and the best SteamGridDB images for what has none; own
 * images are replaced. Steam games: their Steam artwork is the official one, so
 * own images go and only what Steam lacks is added. Returns the types set.
 */
export async function autoArtwork(appid: number, sgdbGameId?: number): Promise<AssetKind[]> {
	const run = newRunId();
	const official = await applyOriginals(appid, sgdbGameId, run);
	// Steam reports the removed own images a moment after the calls return.
	await new Promise((r) => setTimeout(r, 800));
	const rest = isShortcut(appid)
		? await fillKinds(appid, ALL_KINDS.filter((k) => !official.includes(k)), 'all', run)
		: await fillKinds(appid, ALL_KINDS, 'missing', run);
	return [...new Set([...official, ...rest])];
}

/** The best image for each type the game has none of. Returns the types set. */
export function fillMissing(appid: number): Promise<AssetKind[]> {
	return fillKinds(appid, ALL_KINDS, 'missing', newRunId());
}
