import { SteamClient, appStore, overview } from './app';

// Steam-game icons shown in place of Steam's own, inside the Steam UI.
//
// Two layers (both checked in phase 0):
// 1. appStore's icon getters are patched when the plugin loads, so every icon Steam
//    renders from then on asks us first.
// 2. <img> elements already on screen keep their old src until React re-renders
//    them, so a MutationObserver swaps them in every Steam window right away (and
//    puts the original back on reset).

const overrides = new Map<number, string>(); // appid → icon URL
const byHash = new Map<string, number>(); // Steam icon_hash → appid
const watched = new WeakSet<Document>();
const docs = new Set<Document>();
let originals: { icon?: (app: any) => string; cached?: (app: any) => string[] } = {};
let patched = false;
/** Whether any custom icon was set this session (the observers idle until then). */
let used = false;

function owner(obj: any, name: string) {
	for (let p = obj; p; p = Object.getPrototypeOf(p)) {
		if (Object.prototype.hasOwnProperty.call(p, name)) return p;
	}
	return null;
}

/** Patches appStore's icon getters. False until Steam has created appStore. */
function patchStore(): boolean {
	if (patched) return true;
	const store = appStore();
	if (!store) return false;
	const iconOwner = owner(store, 'GetIconURLForApp');
	const cachedOwner = owner(store, 'GetCachedIconURLsForApp');
	if (!iconOwner) {
		console.error('[Quick SteamGrid] appStore.GetIconURLForApp not found: icons of Steam games will not change');
		patched = true;
		return true;
	}
	originals = { icon: iconOwner.GetIconURLForApp, cached: cachedOwner?.GetCachedIconURLsForApp };
	iconOwner.GetIconURLForApp = function (app: any) {
		return overrides.get(app?.appid) ?? originals.icon!.call(this, app);
	};
	if (cachedOwner && originals.cached) {
		cachedOwner.GetCachedIconURLsForApp = function (app: any) {
			const url = overrides.get(app?.appid);
			return url ? [url] : originals.cached!.call(this, app);
		};
	}
	patched = true;
	return true;
}

/** Steam's own icon URL for the app, ignoring our override. */
export function steamIconURL(appid: number): string | null {
	const app = overview(appid);
	const store = appStore();
	if (!app || !store) return null;
	try {
		const cached = originals.cached ? originals.cached.call(store, app) : store.GetCachedIconURLsForApp?.(app);
		if (Array.isArray(cached) && cached.length) return cached[0];
		return (originals.icon ? originals.icon.call(store, app) : store.GetIconURLForApp(app)) || null;
	} catch {
		return null;
	}
}

// --- DOM -----------------------------------------------------------------------

const HASH = /\/([0-9a-f]{40})\.(?:jpg|png|ico)/i;
/** Our own grid URL, as the patched getters return it (see gridIconURL). */
const OURS = /\/customimages\/(\d+)_icon\.png\?v=/;

function forget(d: DOMStringMap) {
	delete d.qsgApp;
	delete d.qsgUrl;
	delete d.qsgOrig;
}

/** Brings one <img> in line with the overrides. */
function swap(img: HTMLImageElement) {
	const src = img.getAttribute('src') ?? '';
	const d = img.dataset;
	if (d.qsgApp) {
		const url = overrides.get(Number(d.qsgApp));
		if (src === d.qsgUrl) {
			// Still showing what we put there: follow a changed or removed override.
			if (url && url !== src) img.src = d.qsgUrl = url;
			else if (!url) {
				img.src = d.qsgOrig ?? src;
				forget(d);
			}
			return;
		}
		// Steam set a new src (another app in a reused element): start over.
		forget(d);
	}
	// Rendered from our patched getters: keep it current, or Steam's icon after a reset.
	const own = OURS.exec(src);
	if (own) {
		const want = overrides.get(Number(own[1])) ?? steamIconURL(Number(own[1]));
		if (want && want !== src) img.src = want;
		return;
	}
	const m = HASH.exec(src);
	const appid = m ? byHash.get(m[1].toLowerCase()) : undefined;
	const url = appid !== undefined ? overrides.get(appid) : undefined;
	if (!url) return;
	d.qsgOrig = src;
	d.qsgApp = String(appid);
	img.src = d.qsgUrl = url;
}

function scan(doc: Document) {
	doc.querySelectorAll<HTMLImageElement>('img').forEach(swap);
}

function watch(doc: Document | null | undefined) {
	if (!doc?.body || watched.has(doc)) return;
	watched.add(doc);
	docs.add(doc);
	const view = doc.defaultView as any;
	const Img = view?.HTMLImageElement ?? HTMLImageElement;
	const El = view?.Element ?? Element;
	new MutationObserver((muts) => {
		if (!used) return; // no custom icon this session: nothing to do
		for (const m of muts) {
			if (m.type === 'attributes') {
				if (m.target instanceof Img) swap(m.target as HTMLImageElement);
				continue;
			}
			m.addedNodes.forEach((n) => {
				if (n instanceof Img) swap(n as HTMLImageElement);
				else if (n instanceof El) (n as Element).querySelectorAll('img').forEach(swap);
			});
		}
	}).observe(doc.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
	scan(doc);
	view?.addEventListener?.('unload', () => docs.delete(doc));
}

/** Waits for a new Steam window's document, then watches it. */
function watchPopup(popup: any) {
	let tries = 0;
	const timer = setInterval(() => {
		const doc: Document | undefined = popup?.m_popup?.document ?? popup?.window?.document;
		if (doc?.body || ++tries > 50) {
			clearInterval(timer);
			watch(doc);
		}
	}, 200);
}

function watchWindows() {
	watch(document);
	const pm = (window as any).g_PopupManager;
	if (!pm) return;
	try {
		for (const popup of pm.GetPopups?.() ?? []) watchPopup(popup);
		pm.AddPopupCreatedCallback?.((popup: any) => watchPopup(popup));
	} catch (e) {
		console.warn('[Quick SteamGrid] cannot follow Steam windows', e);
	}
}

// --- API -----------------------------------------------------------------------

/** Called once when the plugin loads: as early as possible, before the library renders. */
export function installIconOverrides() {
	if (!patchStore()) {
		const timer = setInterval(() => patchStore() && clearInterval(timer), 100);
	}
	if (document.body) watchWindows();
	else document.addEventListener('DOMContentLoaded', watchWindows, { once: true });
}

function rebuildHashes() {
	byHash.clear();
	for (const appid of overrides.keys()) {
		const hash = overview(appid)?.icon_hash;
		if (typeof hash === 'string' && hash) byHash.set(hash.toLowerCase(), appid);
	}
}

/** Shows `url` as the app's icon everywhere in Steam (null: Steam's own again). */
export function setIconOverride(appid: number, url: string | null) {
	if (url) overrides.set(appid, url);
	else overrides.delete(appid);
	used = true;
	rebuildHashes();
	docs.forEach((d) => {
		try {
			// Swap new matches, refresh or undo ours.
			d.querySelectorAll<HTMLImageElement>('img').forEach(swap);
		} catch {
			docs.delete(d);
		}
	});
}

export function setIconOverrides(map: Map<number, string>) {
	overrides.clear();
	map.forEach((url, appid) => overrides.set(appid, url));
	used ||= overrides.size > 0;
	rebuildHashes();
	// The library may not be loaded yet: hashes come from app overviews.
	if (byHash.size < overrides.size) setTimeout(() => rebuildHashes(), 3000);
	docs.forEach(scan);
}

/** URL of a Steam game's icon file in the grid folder, with a version against caching. */
export const gridIconURL = (appid: number | string, v: number | string) => `/customimages/${appid}_icon.png?v=${v}`;

// --- Shortcuts -----------------------------------------------------------------

/** The current user's account id (the userdata folder name). */
export function accountId(): string {
	try {
		const sid = (window as any).App?.m_CurrentUser?.strSteamID;
		return sid ? (BigInt(sid) - BigInt('76561197960265728')).toString() : '';
	} catch {
		return '';
	}
}

/**
 * Puts icon data into the shortcut's overview, the way Steam would. Steam's own
 * process sends icon data only when it thinks it changed, so a new file with
 * the same picture (Reset, then Auto) never arrives. A plain overview is
 * replaced by a copy in the app map, which makes the library re-render.
 */
function putIconData(appid: number, b64: string) {
	const ov = overview(appid);
	if (!ov) return;
	ov.icon_data = b64;
	ov.icon_data_format = 'ico';
	const desc = Object.getOwnPropertyDescriptor(ov, 'icon_data');
	if (desc?.get || desc?.set) return; // an observable overview updates the library by itself
	appStore()?.m_mapApps?.set?.(appid, Object.assign(Object.create(Object.getPrototypeOf(ov)), ov));
}

const iconRuns = new Map<number, number>();
let iconRun = 0;

/**
 * Points a shortcut at an icon file and shows it at once. With `ico` (the file's
 * bytes, base64) the data is put in directly; without it (back to the exe) the
 * old data is cleared and Steam is asked for the new one.
 */
export function setShortcutIcon(appid: number, path: string, ico?: string) {
	// A newer call (Reset then Auto, say) takes over: the older one stops asking.
	const run = ++iconRun;
	iconRuns.set(appid, run);
	const before = overview(appid)?.icon_data;
	SteamClient.Apps.SetShortcutIcon(appid, path);
	if (ico) {
		putIconData(appid, ico);
		return;
	}
	const request = () => {
		try {
			// Steam swaps overview objects on updates: always the current one.
			const ov = overview(appid);
			if (ov) ov.icon_data = undefined;
			SteamClient.Apps.RequestIconDataForApp?.(appid);
		} catch (e) {
			console.warn('[Quick SteamGrid] shortcut icon refresh failed', e);
		}
	};
	request();
	// Steam sometimes drops the request (one for the previous icon is still
	// pending, or the file is read before the path is saved): ask again while the
	// icon has not changed. An answer to an older request can also come last and
	// look like a change, so one final request is made in any case.
	const steps = [800, 1800, 3000];
	let i = 0;
	const check = () => {
		if (iconRuns.get(appid) !== run) return;
		if (i < steps.length) {
			const now = overview(appid)?.icon_data;
			if (!now || now === before) request();
			setTimeout(check, steps[i++]);
			return;
		}
		request();
		iconRuns.delete(appid);
	};
	setTimeout(check, steps[i++]);
}

/** The shortcut's exe from Steam's app details, the fallback for "back to the exe icon". */
export function shortcutExe(appid: number): string {
	try {
		const exe = (window as any).appDetailsStore?.GetAppDetails?.(appid)?.strShortcutExe ?? '';
		return String(exe).replace(/^"(.*)"$/, '$1');
	} catch {
		return '';
	}
}
