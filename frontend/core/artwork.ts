import { SteamClient, appStore, overview } from '../steam/app';
import type { AssetType } from './assets';
import { loadSource, type ImageSource } from './source';

// Applying and resetting artwork through Steam's own API (the same calls as
// "Set custom artwork" in the library).

/** Steam takes only PNG and JPEG: other formats are redrawn as PNG. */
async function toSteamFormat(b64: string, mime: string): Promise<{ b64: string; ext: 'png' | 'jpg' }> {
	if (mime === 'image/png') return { b64, ext: 'png' };
	if (mime === 'image/jpeg') return { b64, ext: 'jpg' };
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

export async function applyArtwork(appid: number, type: AssetType, src: ImageSource) {
	const { b64, mime } = await loadSource(src);
	const img = await toSteamFormat(b64, mime);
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

/** What the game shows now: the custom image if there is one, else Steam's default (Steam games only). */
export function currentArtwork(appid: number, type: ArtType, shortcut: boolean): { url: string | null; custom: boolean } {
	const app = overview(appid);
	try {
		const custom: string[] = app ? (appStore()?.[CUSTOM_GETTERS[type]]?.(app) ?? []) : [];
		if (custom.length) return { url: custom[0], custom: true };
	} catch {
		// fall through to the default
	}
	return { url: shortcut ? null : `${CDN}/${appid}/${DEFAULT_FILES[type]}`, custom: false };
}
