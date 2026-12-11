import { api } from '../sgdb/api';
import type { LibraryApp } from '../steam/library';
import type { LogoPosition } from '../steam/logo';
import { ALL_KINDS, applyImage, isCustom } from './actions';
import { DEFAULT_FILTERS, assetDef, searchParams, type AssetKind, type Motion } from './assets';
import { resolveGame } from './games';
import { findOriginals } from './originals';

// Bulk artwork: find an image for each game and type, show the plan, then apply it
// as one run that can be undone as a whole.

export type BulkMode = 'missing' | 'replace' | 'all';
export type BulkSource = 'original' | 'sgdb';

export interface BulkOptions {
	kinds: AssetKind[];
	mode: BulkMode;
	/** In order of preference. */
	sources: BulkSource[];
	nsfw: boolean;
	humor: boolean;
	motion: Motion;
	/** SteamGridDB needs a key; without one only official artwork is searched. */
	hasKey: boolean;
}

export interface BulkPick {
	url: string;
	thumb: string;
	source: 'steam' | 'gog' | 'sgdb';
	logoPosition?: LogoPosition;
}

export interface BulkRow extends LibraryApp {
	/** Types this game should get under the mode. */
	wanted: AssetKind[];
	picks: Partial<Record<AssetKind, BulkPick>>;
	enabled: boolean;
	result?: 'ok' | 'partial' | 'failed';
}

export interface BulkControl {
	paused: boolean;
	stopped: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs `fn` over items, `n` at a time. */
async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>) {
	let next = 0;
	await Promise.all(
		Array.from({ length: Math.min(n, items.length) }, async () => {
			while (next < items.length) await fn(items[next++]);
		}),
	);
}

/** Calls a backend function again after a pause when SteamGridDB says "too many requests". */
async function patient<T extends { ok: boolean; error?: string }>(call: () => Promise<T>): Promise<T> {
	let r = await call();
	for (let i = 1; i <= 3 && !r.ok && r.error === 'rate_limited'; i++) {
		await sleep(3000 * i);
		r = await call();
	}
	return r;
}

/** Types each game needs under the mode. */
export async function wantedKinds(apps: LibraryApp[], opts: BulkOptions): Promise<Map<number, AssetKind[]>> {
	const out = new Map<number, AssetKind[]>();
	const steamIds = apps.filter((a) => !a.shortcut).map((a) => a.appid);
	const store = opts.mode === 'missing' && steamIds.length ? await storeAssetsAll(steamIds) : {};
	for (const app of apps) {
		const kinds = opts.kinds.filter((kind) => {
			if (opts.mode === 'all') return true;
			if (isCustom(app.appid, kind)) return false;
			if (opts.mode === 'replace' || app.shortcut) return true;
			// "Only what is missing" for a Steam game: what Steam itself lacks.
			const a = store[String(app.appid)];
			if (kind === 'capsule' || kind === 'header' || kind === 'hero') return !a?.[kind];
			return false;
		});
		out.set(app.appid, kinds);
	}
	return out;
}

async function storeAssetsAll(appids: number[]) {
	const all: Record<string, { capsule?: string; header?: string; hero?: string }> = {};
	for (let i = 0; i < appids.length; i += 100) Object.assign(all, await api.storeAssets(appids.slice(i, i + 100)));
	return all;
}

function sgdbParams(kind: AssetKind, opts: BulkOptions) {
	const p = searchParams(assetDef(kind), { ...DEFAULT_FILTERS, nsfw: opts.nsfw, humor: opts.humor, motion: opts.motion });
	return p;
}

async function findOfficial(rows: BulkRow[], opts: BulkOptions, tick: () => void) {
	await pool(rows, 3, async (row) => {
		const need = row.wanted.filter((k) => !row.picks[k]);
		if (need.length) {
			const game = row.shortcut && opts.hasKey ? await resolveGame(row.appid, true) : null;
			const originals = await findOriginals(row.appid, game?.ok ? game.game.id : undefined);
			for (const k of need) {
				const o = originals[k];
				if (o) row.picks[k] = { url: o.url, thumb: o.url, source: o.source, logoPosition: o.logoPosition };
			}
		}
		tick();
	});
}

async function findSgdb(rows: BulkRow[], opts: BulkOptions, tick: () => void) {
	// Steam games: one request per type for up to 50 games at once.
	const steam = rows.filter((r) => !r.shortcut);
	for (const kind of opts.kinds) {
		const need = steam.filter((r) => r.wanted.includes(kind) && !r.picks[kind]);
		for (let i = 0; i < need.length; i += 50) {
			const batch = need.slice(i, i + 50);
			const r = await patient(() => api.bestForSteam(assetDef(kind).endpoint, batch.map((b) => b.appid), sgdbParams(kind, opts)));
			if (r.ok) {
				for (const row of batch) {
					const img = r.best[String(row.appid)];
					if (img) row.picks[kind] = { url: img.url, thumb: img.thumb || img.url, source: 'sgdb' };
				}
			}
		}
	}
	steam.forEach(tick);
	// Shortcuts: find the game by name, then its best image per type.
	await pool(
		rows.filter((r) => r.shortcut),
		2,
		async (row) => {
			const need = row.wanted.filter((k) => !row.picks[k]);
			if (need.length) {
				const game = await resolveGame(row.appid, true);
				if (game.ok) {
					for (const kind of need) {
						const r = await patient(() => api.images(assetDef(kind).endpoint, game.game.id, sgdbParams(kind, opts), 0));
						const img = r.ok ? r.images[0] : undefined;
						if (img) row.picks[kind] = { url: img.url, thumb: img.thumb || img.url, source: 'sgdb' };
					}
				}
			}
			tick();
		},
	);
}

/** Builds the plan: for each game, an image per wanted type from the first source that has one. */
export async function planBulk(apps: LibraryApp[], opts: BulkOptions, onProgress: (done: number, total: number) => void): Promise<BulkRow[]> {
	const wanted = await wantedKinds(apps, opts);
	const rows: BulkRow[] = apps.map((a) => ({ ...a, wanted: wanted.get(a.appid) ?? [], picks: {}, enabled: true })).filter((r) => r.wanted.length);
	const sources = opts.sources.filter((s) => s === 'original' || opts.hasKey);
	const total = rows.length * sources.length;
	let done = 0;
	const tick = () => onProgress(++done, total);
	for (const source of sources) {
		if (source === 'original') await findOfficial(rows, opts, tick);
		else await findSgdb(rows, opts, tick);
	}
	for (const r of rows) r.enabled = Object.keys(r.picks).length > 0;
	return rows;
}

export const pickCount = (rows: BulkRow[]) => rows.reduce((n, r) => n + (r.enabled ? Object.keys(r.picks).length : 0), 0);

/** Applies the plan as one run. Honors pause and stop between images. */
export async function applyBulk(rows: BulkRow[], run: string, control: BulkControl, onProgress: (done: number, total: number) => void) {
	const total = pickCount(rows);
	let done = 0;
	let ok = 0;
	let failed = 0;
	for (const row of rows) {
		if (!row.enabled) continue;
		let rowFailed = 0;
		for (const kind of ALL_KINDS) {
			const pick = row.picks[kind];
			if (!pick) continue;
			while (control.paused && !control.stopped) await sleep(300);
			if (control.stopped) return { ok, failed, stopped: true };
			try {
				await applyImage(row.appid, kind, pick.url, { run, logoPosition: pick.logoPosition });
				ok++;
			} catch (e) {
				console.warn('[Quick SteamGrid] bulk apply failed', row.appid, kind, e);
				failed++;
				rowFailed++;
			}
			onProgress(++done, total);
		}
		row.result = rowFailed === 0 ? 'ok' : rowFailed < Object.keys(row.picks).length ? 'partial' : 'failed';
	}
	return { ok, failed, stopped: false };
}
