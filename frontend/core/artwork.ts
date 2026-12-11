import { SteamClient, appStore, overview } from '../steam/app';
import type { AssetType } from './assets';
import { isAnimatedWebp } from './formats';
import { loadSource, type ImageSource } from './source';

// Applying and resetting artwork through Steam's own API (the same calls as
// "Set custom artwork" in the library).

/**
 * Steam takes only PNG and JPEG: other formats are redrawn as PNG. That would stop
 * an animated WebP, so it is passed as it is under the name of a PNG: Steam's
 * browser looks at the bytes and plays it (SteamGridDB's own plugin does the same).
 */
async function toSteamFormat(b64: string, mime: string): Promise<{ b64: string; ext: 'png' | 'jpg' }> {
	if (mime === 'image/png') return { b64, ext: 'png' };
	if (mime === 'image/jpeg') return { b64, ext: 'jpg' };
	if (mime === 'image/webp' && isAnimatedWebp(b64)) return { b64, ext: 'png' };
	const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
	const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
	const canvas = document.createElement('canvas');
	canvas.width = bitmap.width;
	canvas.height = bitmap.height;
	canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
	bitmap.close();
	const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode_failed'))), 'image/png'));
	const dataUrl = await new Promise<string>((resolve) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.readAsDataURL(png);
	});
	return { b64: dataUrl.slice(dataUrl.indexOf(',') + 1), ext: 'png' };
}

/** `before` runs once the image is ready, right before anything changes. */
export async function applyArtwork(appid: number, type: AssetType, src: ImageSource, before?: () => Promise<void>) {
	const { b64, mime } = await loadSource(src);
	const img = await toSteamFormat(b64, mime);
	await before?.();
	// A custom .jpg wins over a .png of the same type, so the old file goes first.
	await SteamClient.Apps.ClearCustomArtworkForApp(appid, type);
	await new Promise((r) => setTimeout(r, 300));
	await SteamClient.Apps.SetCustomArtworkForApp(appid, img.b64, img.ext, type);
}

export async function resetArtwork(appid: number, type: AssetType) {
	await SteamClient.Apps.ClearCustomArtworkForApp(appid, type);
}

type ArtType = Exclude<AssetType, 4>;

const CUSTOM_GETTERS: Record<ArtType, string> = {
	0: 'GetCustomVerticalCapsuleURLs',
	1: 'GetCustomHeroImageURLs',
	2: 'GetCustomLogoImageURLs',
	3: 'GetCustomLandcapeImageURLs',
};

const CDN = 'https://shared.steamstatic.com/store_item_assets/steam/apps';
const DEFAULT_FILES: Record<ArtType, string> = { 0: 'library_600x900.jpg', 1: 'library_hero.jpg', 2: 'logo.png', 3: 'header.jpg' };

/**
 * Steam's own list of default images, as the library uses them. Newer games keep
 * their assets under hashed names, and the fixed CDN file names may be missing
 * or out of date, so this is asked first. Steam's lists start with the custom
 * images, so call it only for an app without them.
 */
function steamDefaults(app: any, type: ArtType): string[] {
	const details = (window as any).appDetailsStore;
	let all: unknown;
	switch (type) {
		case 0:
			all = appStore()?.GetCachedVerticalCapsuleURL?.(app);
			break;
		case 1:
			all = details?.GetHeroImages?.(app)?.rgHeroImages;
			break;
		case 2:
			all = details?.GetLogoImages?.(app)?.rgLogoImages;
			break;
		case 3:
			all = details?.GetHeaderImages?.(app, false);
			break;
	}
	if (!Array.isArray(all)) return [];
	return all.filter((u): u is string => typeof u === 'string' && u.length > 0);
}

/** What the game shows now: the custom image if there is one, else Steam's default (Steam games only). */
export function currentArtwork(appid: number, type: ArtType, shortcut: boolean): { url: string | null; custom: boolean } {
	const app = overview(appid);
	try {
		const custom: string[] = app ? (appStore()?.[CUSTOM_GETTERS[type]]?.(app) ?? []) : [];
		if (custom.length) return { url: custom[0], custom: true };
	} catch {
		// fall through to the default
	}
	if (shortcut) return { url: null, custom: false };
	try {
		const own = app ? steamDefaults(app, type) : [];
		if (own.length) return { url: own[0], custom: false };
	} catch {
		// fall back to the CDN file name
	}
	return { url: `${CDN}/${appid}/${DEFAULT_FILES[type]}`, custom: false };
}
