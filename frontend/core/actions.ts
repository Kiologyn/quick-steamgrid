import { isShortcut } from '../steam/app';
import { saveLogoPosition, type LogoPosition } from '../steam/logo';
import { ASSETS, assetDef, type AssetKind } from './assets';
import { applyArtwork, currentArtwork, resetArtwork } from './artwork';
import { applyIcon, hasCustomIcon, resetIcon } from './icons';
import { findOriginals } from './originals';
import type { ImageSource } from './source';

// Every change of a game's artwork goes through here.

export const ALL_KINDS: AssetKind[] = ASSETS.map((a) => a.kind);

const typeOf = (kind: AssetKind) => assetDef(kind).type;

/** Whether the app uses its own (custom) image of this kind. */
export function isCustom(appid: number, kind: AssetKind): boolean {
	if (kind === 'icon') return hasCustomIcon(appid);
	const type = typeOf(kind);
	return type !== 4 && currentArtwork(appid, type, isShortcut(appid)).custom;
}

export async function applyImage(appid: number, kind: AssetKind, src: ImageSource, opts: { logoPosition?: LogoPosition } = {}) {
	const type = typeOf(kind);
	if (type === 4) await applyIcon(appid, src);
	else await applyArtwork(appid, type, src);
	if (kind === 'logo' && opts.logoPosition) {
		await saveLogoPosition(appid, opts.logoPosition).catch((e) => console.warn('[Quick SteamGrid] logo position not saved', e));
	}
}

export async function resetImage(appid: number, kind: AssetKind) {
	const type = typeOf(kind);
	if (type === 4) await resetIcon(appid);
	else await resetArtwork(appid, type);
}

/**
 * "Set the official artwork". Steam games: drop own images (Steam's are the
 * official ones) and take Steam's large icon. Shortcuts: everything found.
 */
export async function applyOriginals(appid: number, sgdbGameId?: number): Promise<AssetKind[]> {
	const originals = await findOriginals(appid, sgdbGameId);
	const done: AssetKind[] = [];
	for (const kind of ALL_KINDS) {
		const o = originals[kind];
		if (o) {
			await applyImage(appid, kind, o.url, { logoPosition: o.logoPosition });
			done.push(kind);
		} else if (!isShortcut(appid) && isCustom(appid, kind)) {
			await resetImage(appid, kind);
			done.push(kind);
		}
	}
	return done;
}

/** Drops every own image of the app. */
export async function resetAll(appid: number): Promise<AssetKind[]> {
	const done: AssetKind[] = [];
	for (const kind of ALL_KINDS) {
		if (isCustom(appid, kind)) {
			await resetImage(appid, kind);
			done.push(kind);
		}
	}
	return done;
}
