import { api, readPrepared, type HistoryEntry } from '../sgdb/api';
import { isShortcut } from '../steam/app';
import { accountId } from '../steam/icons';
import { saveLogoPosition, type LogoPosition } from '../steam/logo';
import { ASSETS, assetDef, type AssetKind } from './assets';
import { applyArtwork, currentArtwork, resetArtwork } from './artwork';
import { applyIcon, hasCustomIcon, resetIcon } from './icons';
import { findOriginals } from './originals';
import type { ImageSource } from './source';

// Every change goes through here: it is recorded in the history first, so it can
// be undone (one change, or a whole bulk run).

export const ALL_KINDS: AssetKind[] = ASSETS.map((a) => a.kind);

const typeOf = (kind: AssetKind) => assetDef(kind).type;
const kindOf = (type: number): AssetKind | undefined => ASSETS.find((a) => a.type === type)?.kind;

async function remember(appid: number, kind: AssetKind, run?: string) {
	const r = await api.historyBackup(accountId(), appid, typeOf(kind), run ?? '');
	if (!r.ok) console.warn('[Quick SteamGrid] history backup failed', r.error);
}

/** Whether the app uses its own (custom) image of this kind. */
export function isCustom(appid: number, kind: AssetKind): boolean {
	if (kind === 'icon') return hasCustomIcon(appid);
	const type = typeOf(kind);
	return type !== 4 && currentArtwork(appid, type, isShortcut(appid)).custom;
}

export async function applyImage(appid: number, kind: AssetKind, src: ImageSource, opts: { run?: string; logoPosition?: LogoPosition } = {}) {
	// Recorded only once the image is loaded: a broken one leaves no empty entry.
	const before = () => remember(appid, kind, opts.run);
	const type = typeOf(kind);
	if (type === 4) await applyIcon(appid, src, before);
	else await applyArtwork(appid, type, src, before);
	if (kind === 'logo' && opts.logoPosition) {
		await saveLogoPosition(appid, opts.logoPosition).catch((e) => console.warn('[Quick SteamGrid] logo position not saved', e));
	}
}

export async function resetImage(appid: number, kind: AssetKind, run?: string) {
	await remember(appid, kind, run);
	const type = typeOf(kind);
	if (type === 4) await resetIcon(appid);
	else await resetArtwork(appid, type);
}

/** Puts back what was there before a change. */
export async function undoEntry(entry: HistoryEntry) {
	const kind = kindOf(entry.type);
	if (!kind) throw new Error('bad_value');
	const r = await api.historyTake(entry.id);
	if (!r.ok) throw new Error(r.error);
	const type = typeOf(kind);
	if (r.file?.ok) {
		const img = await readPrepared(r.file);
		if (type === 4) await applyIcon(entry.appid, img);
		else await applyArtwork(entry.appid, type, img);
	} else if (entry.ext) {
		throw new Error('history_file_missing');
	} else if (type === 4) {
		await resetIcon(entry.appid);
	} else {
		await resetArtwork(entry.appid, type);
	}
	return kind;
}

/** Undoes the newest change of an app; null when there is none. */
export async function undoLast(appid: number): Promise<AssetKind | null> {
	const [last] = await api.historyList(appid);
	return last ? undoEntry(last) : null;
}

/** Undoes a whole bulk run, newest change first. */
export async function undoRun(run: string, onProgress?: (done: number, total: number) => void) {
	const entries = await api.historyList(0, run);
	let done = 0;
	for (const e of entries) {
		try {
			await undoEntry(e);
		} catch (err) {
			console.warn('[Quick SteamGrid] undo failed', e, err);
		}
		onProgress?.(++done, entries.length);
	}
	return entries.length;
}

/**
 * "Set the official artwork". Steam games: drop own images (Steam's are the
 * official ones) and take Steam's large icon. Shortcuts: everything found.
 */
export async function applyOriginals(appid: number, sgdbGameId?: number, run?: string): Promise<AssetKind[]> {
	const originals = await findOriginals(appid, sgdbGameId);
	const done: AssetKind[] = [];
	for (const kind of ALL_KINDS) {
		const o = originals[kind];
		if (o) {
			await applyImage(appid, kind, o.url, { run, logoPosition: o.logoPosition });
			done.push(kind);
		} else if (!isShortcut(appid) && isCustom(appid, kind)) {
			await resetImage(appid, kind, run);
			done.push(kind);
		}
	}
	return done;
}

/** Drops every own image of the app (recorded, so it can be undone). */
export async function resetAll(appid: number, run?: string): Promise<AssetKind[]> {
	const done: AssetKind[] = [];
	for (const kind of ALL_KINDS) {
		if (isCustom(appid, kind)) {
			await resetImage(appid, kind, run);
			done.push(kind);
		}
	}
	return done;
}

export const newRunId = () => `run-${Date.now()}`;
