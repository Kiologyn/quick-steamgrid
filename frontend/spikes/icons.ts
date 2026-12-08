import { findModuleByExport } from 'millennium';
import { callJson, record } from './report';
import { SC, appStore, overview } from './steam';

// Icon checks: overriding Steam-game icons inside the UI and real .ico files for shortcuts.

const overrides = new Map<number, string>();
const calls = new Map<number, number>();
// Every call of the two Steam functions, for any app: shows whether the library list uses them at all.
const totals = { icon: 0, cached: 0 };
const firstStack = new Map<number, string>();
let unpatch: (() => void) | null = null;

const shortStack = () => (new Error().stack ?? '').split('\n').slice(2, 7).map((s) => s.trim()).join(' | ');

function owner(obj: any, name: string) {
	for (let p = obj; p; p = Object.getPrototypeOf(p)) {
		if (Object.prototype.hasOwnProperty.call(p, name)) return p;
	}
	return null;
}

export function installIconOverride() {
	if (unpatch) return 'already installed';
	const store = appStore();
	const iconOwner = owner(store, 'GetIconURLForApp');
	const cachedOwner = owner(store, 'GetCachedIconURLsForApp');
	if (!iconOwner) throw new Error('GetIconURLForApp not found');
	const origIcon = iconOwner.GetIconURLForApp;
	const origCached = cachedOwner?.GetCachedIconURLsForApp;
	const hit = (id: number) => {
		calls.set(id, (calls.get(id) ?? 0) + 1);
		if (!firstStack.has(id)) firstStack.set(id, shortStack());
	};

	iconOwner.GetIconURLForApp = function (app: any) {
		totals.icon++;
		const url = overrides.get(app?.appid);
		if (url) {
			hit(app.appid);
			return url;
		}
		return origIcon.call(this, app);
	};
	if (cachedOwner) {
		cachedOwner.GetCachedIconURLsForApp = function (app: any) {
			totals.cached++;
			const url = overrides.get(app?.appid);
			if (url) {
				hit(app.appid);
				return [url];
			}
			return origCached.call(this, app);
		};
	}
	unpatch = () => {
		iconOwner.GetIconURLForApp = origIcon;
		if (cachedOwner) cachedOwner.GetCachedIconURLsForApp = origCached;
		unpatch = null;
	};
	return iconOwner === store ? 'patched instance' : 'patched prototype';
}

export function drawTestIcon(ctx: CanvasRenderingContext2D, size: number) {
	ctx.fillStyle = '#d6249f';
	ctx.fillRect(0, 0, size, size);
	ctx.fillStyle = '#ffffff';
	ctx.font = `bold ${Math.round(size * 0.7)}px sans-serif`;
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.fillText('Q', size / 2, size / 2 + size * 0.04);
}

function canvasPng(size: number): Promise<Uint8Array> {
	const c = document.createElement('canvas');
	c.width = c.height = size;
	drawTestIcon(c.getContext('2d')!, size);
	return new Promise((resolve, reject) =>
		c.toBlob((b) => (b ? b.arrayBuffer().then((buf) => resolve(new Uint8Array(buf))) : reject(new Error('toBlob failed'))), 'image/png'),
	);
}

export function testIconDataUrl(size = 64) {
	const c = document.createElement('canvas');
	c.width = c.height = size;
	drawTestIcon(c.getContext('2d')!, size);
	return c.toDataURL('image/png');
}

/** Multi-size .ico with PNG frames (Windows Vista+). */
export async function makeIco(sizes = [16, 24, 32, 48, 64, 128, 256]) {
	const frames = await Promise.all(sizes.map(canvasPng));
	const headerSize = 6 + 16 * sizes.length;
	const total = headerSize + frames.reduce((n, f) => n + f.length, 0);
	const out = new Uint8Array(total);
	const view = new DataView(out.buffer);
	view.setUint16(0, 0, true);
	view.setUint16(2, 1, true);
	view.setUint16(4, sizes.length, true);
	let offset = headerSize;
	sizes.forEach((size, i) => {
		const e = 6 + 16 * i;
		view.setUint8(e, size >= 256 ? 0 : size);
		view.setUint8(e + 1, size >= 256 ? 0 : size);
		view.setUint16(e + 4, 1, true);
		view.setUint16(e + 6, 32, true);
		view.setUint32(e + 8, frames[i].length, true);
		view.setUint32(e + 12, offset, true);
		out.set(frames[i], offset);
		offset += frames[i].length;
	});
	return out;
}

export function toBase64(bytes: Uint8Array) {
	let s = '';
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(s);
}

/** Forces a re-render of one app by briefly changing an observable field. */
function nudge(appid: number) {
	const ov = overview(appid);
	if (!ov) return 'no overview';
	const hash = ov.icon_hash;
	try {
		ov.icon_hash = `${hash}-qsg`;
	} catch (e) {
		return `set failed: ${String(e)}`;
	}
	const changed = ov.icon_hash !== hash;
	setTimeout(() => {
		ov.icon_hash = hash;
	}, 60);
	return changed ? 'nudged icon_hash' : 'icon_hash did not change';
}

export function overrideIcon(appid: number, url: string, withNudge: boolean) {
	const how = installIconOverride();
	overrides.set(appid, url);
	calls.set(appid, 0);
	firstStack.delete(appid);
	const before = { ...totals };
	const nudged = withNudge ? nudge(appid) : 'no nudge';
	const key = `icon_override_${appid}_${withNudge ? 'nudge' : 'plain'}`;
	const snapshot = (after: string) =>
		record(`${key}_${after}`, {
			how,
			nudged,
			store_is_ui_module: storeIsUiModule(),
			calls_for_app: calls.get(appid) ?? 0,
			calls_any_app: { icon: totals.icon - before.icon, cached: totals.cached - before.cached },
			first_stack: firstStack.get(appid) ?? null,
		});
	// 3 s: did anything re-render by itself; 20 s: after the user scrolled or collapsed the list.
	setTimeout(() => snapshot('3s'), 3000);
	setTimeout(() => snapshot('20s'), 20000);
}

/** Whether window.appStore is the same object Steam's webpack modules export. */
function storeIsUiModule() {
	try {
		return !!findModuleByExport((e: any) => e === appStore());
	} catch (e) {
		return String(e);
	}
}

export function clearIconOverride(appid: number) {
	overrides.delete(appid);
	nudge(appid);
	clearDomOverride(appid);
	if (localStorage.getItem(PERSIST_KEY) === String(appid)) localStorage.removeItem(PERSIST_KEY);
	record(`icon_override_${appid}_cleared`, { remaining: overrides.size });
}

// --- Override from plugin start: the real plugin will set icons before the library list renders.

const PERSIST_KEY = 'qsg-spike-icon-at-start';

export function persistIconOverride(appid: number) {
	localStorage.setItem(PERSIST_KEY, String(appid));
	record('icon_persist', { appid, note: 'applies after Steam restart' });
}

/** Called at plugin load: patch right away, count every icon lookup, apply a persisted test override. */
export function startIconWatch() {
	const t0 = performance.now();
	const persisted = Number(localStorage.getItem(PERSIST_KEY)) || 0;
	const tryInstall = (): string => {
		if (!appStore()) return '';
		const how = installIconOverride();
		if (persisted) overrides.set(persisted, testIconDataUrl(64));
		return how;
	};
	let how = tryInstall();
	const timer = how ? 0 : window.setInterval(() => (how = tryInstall()) && clearInterval(timer), 100);
	const installedAt = () => Math.round(performance.now() - t0);
	const snap = (label: string) =>
		record(`icon_startup_${label}`, {
			how: how || 'not installed',
			installed_after_ms: installedAt(),
			totals: { ...totals },
			persisted,
			calls_for_persisted: persisted ? (calls.get(persisted) ?? 0) : null,
			first_stack: persisted ? (firstStack.get(persisted) ?? null) : null,
			dom: scanDom(persisted || 0),
		});
	setTimeout(() => snap('10s'), 10000);
	setTimeout(() => snap('30s'), 30000);
}

// --- DOM: what <img> the library list actually shows, and replacing it directly.

function steamDocs(): Document[] {
	const docs = new Set<Document>([document]);
	const main = (window as any).g_PopupManager?.GetExistingPopup?.('SP Desktop_uid0')?.m_popup?.document;
	if (main) docs.add(main);
	return [...docs];
}

/** Library icons are <img> whose src contains the app's icon_hash. */
function iconImgs(appid: number): HTMLImageElement[] {
	const hash = overview(appid)?.icon_hash;
	if (!hash) return [];
	return steamDocs().flatMap((d) => Array.from(d.querySelectorAll<HTMLImageElement>('img')).filter((img) => img.src.includes(hash) || img.dataset.qsgOrig?.includes(hash)));
}

function scanDom(appid: number) {
	const docs = steamDocs();
	const imgs = docs.flatMap((d) => Array.from(d.querySelectorAll<HTMLImageElement>('img')));
	const assets = imgs.filter((i) => i.src.includes('/assets/'));
	const mine = appid ? iconImgs(appid) : [];
	return {
		docs: docs.length,
		imgs: imgs.length,
		asset_imgs: assets.length,
		sample: assets.slice(0, 3).map((i) => ({ src: i.src.slice(0, 120), cls: String(i.className).slice(0, 80) })),
		for_app: mine.map((i) => ({ src: i.src.slice(0, 120), cls: String(i.className).slice(0, 80), parent: String(i.parentElement?.className ?? '').slice(0, 80) })),
	};
}

const domObservers = new Map<number, MutationObserver[]>();

/** Replaces the icon <img> directly and keeps it replaced when React re-renders it. */
export function domOverride(appid: number, url: string) {
	clearDomOverride(appid);
	const hash = overview(appid)?.icon_hash;
	let replaced = 0;
	const apply = (img: HTMLImageElement) => {
		if (!hash || !img.src.includes(hash)) return;
		img.dataset.qsgOrig = img.src;
		img.src = url;
		replaced++;
	};
	const observers = steamDocs().map((d) => {
		d.querySelectorAll<HTMLImageElement>('img').forEach(apply);
		const mo = new MutationObserver((muts) => {
			for (const m of muts) {
				if (m.type === 'attributes' && m.target instanceof HTMLImageElement) apply(m.target);
				m.addedNodes.forEach((n) => {
					if (n instanceof HTMLImageElement) apply(n);
					else if (n instanceof Element) n.querySelectorAll('img').forEach(apply);
				});
			}
		});
		mo.observe(d.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
		return mo;
	});
	domObservers.set(appid, observers);
	const now = replaced;
	setTimeout(() => record(`icon_dom_${appid}`, { hash, replaced_at_once: now, replaced_after_20s: replaced, dom: scanDom(appid) }), 20000);
	record(`icon_dom_${appid}_start`, { hash, replaced_at_once: now });
}

function clearDomOverride(appid: number) {
	domObservers.get(appid)?.forEach((mo) => mo.disconnect());
	domObservers.delete(appid);
	for (const img of iconImgs(appid)) {
		if (img.dataset.qsgOrig) {
			img.src = img.dataset.qsgOrig;
			delete img.dataset.qsgOrig;
		}
	}
}

export function iconCallCounts() {
	return Object.fromEntries(calls);
}

export async function setTestShortcutIcon(appid: number) {
	const ico = await makeIco();
	const written = await callJson(backend.spike_write_b64(`shortcut-${appid}.ico`, toBase64(ico)));
	if (written.error) throw new Error(written.error);
	const before = String(appStore().GetIconURLForApp(overview(appid))).slice(0, 80);
	SC.Apps.SetShortcutIcon(appid, written.path);
	const refresh = refreshShortcutIcon(appid);
	setTimeout(() => {
		const ov = overview(appid);
		record(`shortcut_icon_${appid}`, {
			ico_bytes: ico.length,
			written,
			before,
			after: String(appStore().GetIconURLForApp(ov)).slice(0, 80),
			refresh,
			icon_data_format: ov?.icon_data_format,
		});
	}, 2000);
}

/**
 * Steam keeps the old icon_data until restart. With icon_data undefined,
 * GetIconURLForApp asks the client again via RequestIconDataForApp.
 */
function refreshShortcutIcon(appid: number) {
	const ov = overview(appid);
	if (!ov) return 'no overview';
	try {
		ov.icon_data = undefined;
		SC.Apps.RequestIconDataForApp(appid);
		return 'icon_data cleared, requested';
	} catch (e) {
		return `refresh failed: ${String(e)}`;
	}
}

/** An empty icon is ignored by SetShortcutIcon, so "back to the exe icon" means pointing at the exe. */
export function restoreShortcutIcon(appid: number, original: string, exe: string) {
	// shortcuts.vdf is re-read on page open, so after a test it already points at our .ico.
	const ours = /quick-steamgrid[\\/]+spike[\\/]/i.test(original);
	const target = original && !ours ? original : exe.replace(/^"|"$/g, '');
	const before = String(appStore().GetIconURLForApp(overview(appid))).slice(0, 60);
	SC.Apps.SetShortcutIcon(appid, target);
	const refresh = refreshShortcutIcon(appid);
	setTimeout(() => {
		const ov = overview(appid);
		const after = String(appStore().GetIconURLForApp(ov)).slice(0, 60);
		record(`shortcut_icon_${appid}_restored`, { original, target, refresh, before, after, changed: before !== after });
	}, 2000);
}
