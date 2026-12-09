import { toaster } from 'millennium';
import { applyOriginals, newRunId, resetAll } from './core/actions';
import type { AssetKind } from './core/assets';
import { applyBulk, planBulk } from './core/bulk';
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

function report(appid: number, key: 'toast.originals' | 'toast.filled' | 'toast.removed', kinds: AssetKind[]) {
	const none = key === 'toast.originals' ? t('toast.noOriginals') : t('toast.nothing');
	notify(appid, kinds.length ? t(key, { list: kindList(kinds) }) : none);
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
	originals: (appid) => guarded(appid, async () => report(appid, 'toast.originals', await applyOriginals(appid, await sgdbGameId(appid)))),
	fill: (appid) =>
		guarded(appid, async () => {
			const s = currentSettings();
			const app = { appid, name: appName(appid), shortcut: isShortcut(appid) };
			const rows = await planBulk(
				[app],
				{ kinds: ['capsule', 'header', 'hero', 'logo', 'icon'], mode: 'missing', sources: ['original', 'sgdb'], nsfw: !!s?.nsfw, humor: !!s?.humor, hasKey: !!s?.hasKey },
				() => {},
			);
			const picks = rows[0]?.picks ?? {};
			await applyBulk(rows, newRunId(), { paused: false, stopped: false }, () => {});
			report(appid, 'toast.filled', Object.keys(picks) as AssetKind[]);
		}),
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
