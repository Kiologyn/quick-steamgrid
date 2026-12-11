import { api, type IconEntry } from '../sgdb/api';
import { appStore, isShortcut, overview } from '../steam/app';
import { accountId, gridIconURL, setIconOverride, setIconOverrides, setShortcutIcon, shortcutExe, steamIconURL } from '../steam/icons';
import { ICO_SIZES, base64ToBytes, buildIco, bytesToBase64, fitSquare, largestPng } from './ico';
import { currentSettings, loadSettings } from './settings';
import { loadSource, type ImageSource } from './source';

// Icons: Steam games get an override inside the Steam UI (steam/icons.ts),
// shortcuts get a real .ico through Steam's SetShortcutIcon. Deep mode (off by
// default) also replaces Steam's own files of a Steam game: see backend/icons.lua.

let registry: Record<string, IconEntry> = {};

const log = (msg: string, e?: unknown) => console.warn(`[Quick SteamGrid] ${msg}`, e ?? '');

/** Reads the registry and shows saved Steam-game icons. Called when the plugin loads. */
export async function loadIcons() {
	const r = await api.icons();
	if (!r.ok) return console.error('[Quick SteamGrid] icons not loaded', r.error);
	registry = r.icons;
	const games = new Map<number, string>();
	for (const [id, e] of Object.entries(registry)) if (e?.kind === 'game') games.set(Number(id), gridIconURL(id, e.v));
	setIconOverrides(games);
	await loadSettings();
	if (currentSettings()?.deepIcons) followIconHashes();
	refreshShortcutIcons();
}

/**
 * After a restart Steam sometimes shows a shortcut's old icon, or none, until the
 * next one: once the library is loaded, point each shortcut at its .ico again
 * (if shortcuts.vdf missed the change) and have Steam read the icon anew.
 */
function refreshShortcutIcons() {
	let tries = 0;
	const timer = setInterval(async () => {
		const account = accountId();
		if ((!account || !appStore()) && ++tries < 60) return;
		clearInterval(timer);
		const list = await api.shortcutIcons(account);
		for (const [id, { path }] of Object.entries(list)) {
			const appid = Number(id);
			for (let i = 0; i < 30 && !overview(appid); i++) await new Promise((r) => setTimeout(r, 1000));
			if (!overview(appid)) continue;
			try {
				setShortcutIcon(appid, path);
			} catch (e) {
				log(`shortcut icon of ${id} not refreshed`, e);
			}
		}
	}, 1000);
}

export const hasCustomIcon = (appid: number) => !!registry[String(appid)];

// --- Images --------------------------------------------------------------------

async function decodeBlob(blob: Blob): Promise<ImageBitmap> {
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
		} catch (e) {
			// Others have a wrong size in their header: take the PNG out.
			const png = largestPng(new Uint8Array(await blob.arrayBuffer()));
			if (!png) throw e;
			return await createImageBitmap(new Blob([png], { type: 'image/png' }));
		} finally {
			URL.revokeObjectURL(objectUrl);
		}
	}
}

async function decode(src: ImageSource): Promise<ImageBitmap> {
	const { b64, mime } = await loadSource(src);
	return decodeBlob(new Blob([base64ToBytes(b64)], { type: mime }));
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

async function icoOf(image: ImageBitmap): Promise<Uint8Array> {
	return buildIco(await Promise.all(ICO_SIZES.map(async (size) => ({ size, png: await squarePng(image, size) }))));
}

// --- Steam's data on a game ------------------------------------------------------

const metas = new Map<number, Promise<{ clienticon?: string }>>();

/** Steam's icon hashes for a Steam game, from SteamGridDB ({} when unknown). */
function steamMeta(appid: number): Promise<{ clienticon?: string }> {
	if (!metas.has(appid)) {
		metas.set(
			appid,
			api.steamMeta(appid).then((r) => {
				if (!r.ok) metas.delete(appid); // try again next time
				return r.ok ? { clienticon: r.clienticon } : {};
			}),
		);
	}
	return metas.get(appid)!;
}

// --- Deep mode -------------------------------------------------------------------

/** Replaces Steam's own icon files of a Steam game with `image`. */
async function placeDeep(appid: number, image: ImageBitmap) {
	const iconHash = String(overview(appid)?.icon_hash ?? '');
	const { clienticon = '' } = await steamMeta(appid);
	const [png, ico] = await Promise.all([squarePng(image, 256), icoOf(image)]);
	const r = await api.deepApply(appid, iconHash, clienticon, bytesToBase64(png), bytesToBase64(ico));
	if (!r.ok) throw new Error(r.error);
	const e = registry[String(appid)];
	if (e) e.deep = { icon_hash: iconHash || undefined, clienticon: clienticon || undefined };
}

/** Deep mode was turned on: place every Steam-game icon already set. */
export async function deepPlaceAll() {
	for (const [id, e] of Object.entries(registry)) {
		if (e.kind !== 'game') continue;
		try {
			const blob = await (await fetch(gridIconURL(id, e.v))).blob();
			const image = await decodeBlob(blob);
			try {
				await placeDeep(Number(id), image);
			} finally {
				image.close();
			}
		} catch (err) {
			log(`deep icon for ${id} failed`, err);
		}
	}
}

/** Deep mode was turned off: the backend gave Steam its files back. */
export function deepForgetAll() {
	for (const e of Object.values(registry)) delete e.deep;
}

/**
 * After a game update its icon_hash may change and Steam caches the icon under a
 * new name: move our file there. Waits for the library to load.
 */
function followIconHashes() {
	const pending = Object.entries(registry).filter(([, e]) => e.kind === 'game' && e.deep);
	if (!pending.length) return;
	let tries = 0;
	const timer = setInterval(async () => {
		if (!overview(Number(pending[0][0])) && ++tries < 60) return;
		clearInterval(timer);
		for (const [id, e] of pending) {
			const hash = overview(Number(id))?.icon_hash;
			if (!hash || hash === e.deep?.icon_hash) continue;
			const r = await api.deepApply(Number(id), hash, e.deep?.clienticon ?? '', '', '');
			if (r.ok) e.deep = { ...e.deep, icon_hash: hash };
			else log(`deep icon for ${id} not moved`, r.error);
		}
	}, 1000);
}

// --- Apply and reset ------------------------------------------------------------

/** `before` runs once the image is ready, right before anything changes. */
export async function applyIcon(appid: number, src: ImageSource, before?: () => Promise<void>) {
	const image = await decode(src);
	try {
		if (isShortcut(appid)) {
			const ico = bytesToBase64(await icoOf(image));
			await before?.();
			const r = await api.setShortcutIcon(accountId(), appid, ico);
			if (!r.ok) throw new Error(r.error);
			setShortcutIcon(appid, r.path, ico);
			registry[String(appid)] = { v: r.v, kind: 'shortcut' };
		} else {
			const png = await squarePng(image, 256);
			await before?.();
			const r = await api.setGameIcon(accountId(), appid, bytesToBase64(png));
			if (!r.ok) throw new Error(r.error);
			registry[String(appid)] = { ...registry[String(appid)], v: r.v, kind: 'game' };
			setIconOverride(appid, gridIconURL(appid, r.v));
			// The icon is set either way; deep mode is extra.
			if (currentSettings()?.deepIcons) await placeDeep(appid, image).catch((e) => log('deep icon failed', e));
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
		// The backend reads the old icon or the exe's own one; Steam may not send it.
		setShortcutIcon(appid, target, r.restore ? r.ico : undefined);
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
