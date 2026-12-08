import { api, downloadImage } from '../sgdb/api';
import { appStore, isShortcut, overview } from '../steam/app';
import { accountId, gridIconURL, setIconOverride, setIconOverrides, setShortcutIcon, shortcutExe, steamIconURL } from '../steam/icons';
import { ICO_SIZES, base64ToBytes, buildIco, bytesToBase64, fitSquare } from './ico';

// Icons: Steam games get an override inside the Steam UI (steam/icons.ts),
// shortcuts get a real .ico through Steam's SetShortcutIcon.

export interface IconEntry {
	v: number;
	kind: 'game' | 'shortcut';
}

let registry: Record<string, IconEntry> = {};

/** Reads the registry and shows saved Steam-game icons. Called when the plugin loads. */
export async function loadIcons() {
	const r = await api.icons();
	if (!r.ok) return console.error('[Quick SteamGrid] icons not loaded', r.error);
	registry = r.icons;
	const games = new Map<number, string>();
	for (const [id, e] of Object.entries(registry)) if (e?.kind === 'game') games.set(Number(id), gridIconURL(id, e.v));
	setIconOverrides(games);
}

export const hasCustomIcon = (appid: number) => !!registry[String(appid)];

async function decode(url: string): Promise<ImageBitmap> {
	const { b64, mime } = await downloadImage(url);
	const blob = new Blob([base64ToBytes(b64)], { type: mime });
	try {
		return await createImageBitmap(blob);
	} catch {
		// Some .ico files only decode through <img>.
		const objectUrl = URL.createObjectURL(blob);
		try {
			const img = new Image();
			img.src = objectUrl;
			await img.decode();
			return await createImageBitmap(img);
		} finally {
			URL.revokeObjectURL(objectUrl);
		}
	}
}

function squarePng(image: ImageBitmap, size: number): Promise<Uint8Array> {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = size;
	const ctx = canvas.getContext('2d')!;
	ctx.imageSmoothingQuality = 'high';
	const r = fitSquare(image.width, image.height, size);
	ctx.drawImage(image, r.x, r.y, r.w, r.h);
	return new Promise((resolve, reject) =>
		canvas.toBlob((b) => (b ? b.arrayBuffer().then((buf) => resolve(new Uint8Array(buf))) : reject(new Error('encode_failed'))), 'image/png'),
	);
}

export async function applyIcon(appid: number, url: string) {
	const image = await decode(url);
	try {
		if (isShortcut(appid)) {
			const frames = await Promise.all(ICO_SIZES.map(async (size) => ({ size, png: await squarePng(image, size) })));
			const r = await api.setShortcutIcon(accountId(), appid, bytesToBase64(buildIco(frames)));
			if (!r.ok) throw new Error(r.error);
			setShortcutIcon(appid, r.path);
			registry[String(appid)] = { v: r.v, kind: 'shortcut' };
		} else {
			const png = await squarePng(image, 256);
			const r = await api.setGameIcon(accountId(), appid, bytesToBase64(png));
			if (!r.ok) throw new Error(r.error);
			registry[String(appid)] = { v: r.v, kind: 'game' };
			setIconOverride(appid, gridIconURL(appid, r.v));
		}
	} finally {
		image.close();
	}
}

export async function resetIcon(appid: number) {
	const r = await api.resetIcon(accountId(), appid);
	if (!r.ok) throw new Error(r.error);
	delete registry[String(appid)];
	if (isShortcut(appid)) {
		const target = r.restore || shortcutExe(appid);
		if (!target) throw new Error('no_original_icon');
		setShortcutIcon(appid, target);
	} else {
		setIconOverride(appid, null);
	}
}

/** The icon the app shows now and whether it is ours. */
export function currentIcon(appid: number): { url: string | null; custom: boolean } {
	const custom = hasCustomIcon(appid);
	if (isShortcut(appid)) {
		const app = overview(appid);
		let url: string | null = null;
		try {
			url = app ? appStore()?.GetIconURLForApp(app) || null : null;
		} catch {
			// no icon yet
		}
		return { url, custom };
	}
	const e = registry[String(appid)];
	return { url: e ? gridIconURL(appid, e.v) : steamIconURL(appid), custom };
}
