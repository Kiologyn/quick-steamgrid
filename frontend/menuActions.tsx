import { toaster } from 'millennium';
import { ALL_KINDS, applyOriginals, newRunId, resetAll } from './core/actions';
import type { AssetKind } from './core/assets';
import { applyBulk, planBulk, type BulkMode } from './core/bulk';
import { resolveGame } from './core/games';
import { currentIcon } from './core/icons';
import { currentSettings, isSkipped, loadSettings, saveSkip } from './core/settings';
import { t, type Key } from './i18n';
import { appName, isShortcut } from './steam/app';
import type { MenuActions } from './steam/contextMenu';
import { openWindow } from './steam/window';
import { ArtworkManager } from './ui/ArtworkManager';
import { BulkWizard } from './ui/BulkWizard';
import { errorText } from './ui/common';

// What the game's context menu does. Quick actions report back with a Steam notification.

/**
 * A Steam notification: the game's name as the title and its icon, so the short
 * result in the body fits on its one line.
 */
function notify(appid: number, body: string) {
	const icon = currentIcon(appid).url;
	try {
		toaster.toast({
			title: appName(appid),
			body,
			logo: icon ? <img src={icon} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : undefined,
			duration: 4000,
		});
	} catch (e) {
		console.log('[Quick SteamGrid]', appName(appid), body, e);
	}
}

const kindList = (kinds: AssetKind[]) => kinds.map((k) => t(`asset.${k}` as Key)).join(', ');

function report(appid: number, key: 'toast.auto' | 'toast.filled' | 'toast.removed', kinds: AssetKind[]) {
	notify(appid, kinds.length ? t(key, { list: kindList(kinds) }) : t('toast.nothing'));
}

/** Finds and applies the best image per type: official first, then SteamGridDB. */
async function fillKinds(appid: number, kinds: AssetKind[], mode: BulkMode, run: string): Promise<AssetKind[]> {
	if (!kinds.length) return [];
	const s = currentSettings();
	const app = { appid, name: appName(appid), shortcut: isShortcut(appid) };
	const rows = await planBulk([app], { kinds, mode, sources: ['original', 'sgdb'], nsfw: !!s?.nsfw, humor: !!s?.humor, hasKey: !!s?.hasKey }, () => {});
	await applyBulk(rows, run, { paused: false, stopped: false }, () => {});
	return Object.keys(rows[0]?.picks ?? {}) as AssetKind[];
}

async function guarded(appid: number, fn: () => Promise<void>) {
	try {
		await loadSettings();
		await fn();
	} catch (e) {
		console.error('[Quick SteamGrid] menu action failed', e);
		notify(appid, errorText(e instanceof Error ? e.message : String(e)));
	}
}

async function sgdbGameId(appid: number) {
	if (!isShortcut(appid) || !currentSettings()?.hasKey) return undefined;
	const g = await resolveGame(appid, true);
	return g.ok ? g.game.id : undefined;
}

export const menuActions: MenuActions = {
	open(appid) {
		openWindow(`Quick SteamGrid — ${appName(appid)}`, <ArtworkManager key={`a${appid}-${Date.now()}`} appid={appid} />);
	},
	/**
	 * The official artwork, and the best SteamGridDB images for what has none; own
	 * images are replaced. Steam games: their Steam artwork is the official one, so
	 * own images go and only what Steam lacks is added.
	 */
	auto: (appid) =>
		guarded(appid, async () => {
			const run = newRunId();
			const official = await applyOriginals(appid, await sgdbGameId(appid), run);
			// Steam reports the removed own images a moment after the calls return.
			await new Promise((r) => setTimeout(r, 800));
			const rest = isShortcut(appid)
				? await fillKinds(appid, ALL_KINDS.filter((k) => !official.includes(k)), 'all', run)
				: await fillKinds(appid, ALL_KINDS, 'missing', run);
			report(appid, 'toast.auto', [...new Set([...official, ...rest])]);
		}),
	fill: (appid) => guarded(appid, async () => report(appid, 'toast.filled', await fillKinds(appid, ALL_KINDS, 'missing', newRunId()))),
	resetAll: (appid) => guarded(appid, async () => report(appid, 'toast.removed', await resetAll(appid))),
	toggleSkip: (appid) =>
		guarded(appid, async () => {
			const skip = !isSkipped(appid);
			const r = await saveSkip(appid, skip);
			if (!r.ok) throw new Error(r.error);
			notify(appid, t(skip ? 'toast.skip' : 'toast.unskip'));
		}),
	isSkipped,
	bulk(appid) {
		openBulk(appid);
	},
};

export function openBulk(appid?: number) {
	openWindow(`Quick SteamGrid — ${t('bulk.title')}`, <BulkWizard key={`b${Date.now()}`} appid={appid} />);
}
