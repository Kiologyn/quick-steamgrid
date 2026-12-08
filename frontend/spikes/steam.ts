// Small helpers over Steam's globals for the phase 0 checks.

export const SC: any = (window as any).SteamClient;

export const SHORTCUT_APP_TYPE = 1073741824;
export const EUIMODE_GAMEPAD = 4;

export function appStore(): any {
	return (window as any).appStore;
}

export function accountId(): string {
	const sid = (window as any).App?.m_CurrentUser?.strSteamID;
	if (!sid) throw new Error('No current user');
	return (BigInt(sid) - BigInt('76561197960265728')).toString();
}

/** collectionStore.allAppsCollection throws until Steam's collections are loaded; appStore.allApps is the fallback. */
export function allApps(): any[] {
	try {
		const all = (window as any).collectionStore?.allAppsCollection?.allApps;
		if (Array.isArray(all) && all.length) return all;
	} catch {
		// not ready yet
	}
	const fallback = appStore()?.allApps;
	return Array.isArray(fallback) ? fallback : [];
}

/** Waits until Steam has the library loaded (or gives up after `ms`). */
export async function waitForApps(ms = 30000): Promise<number> {
	const start = Date.now();
	while (Date.now() - start < ms) {
		const n = allApps().length;
		if (n) return n;
		await new Promise((r) => setTimeout(r, 500));
	}
	return 0;
}

export const isOwnedGame = (a: any) => a?.app_type !== SHORTCUT_APP_TYPE && !!a?.icon_hash;

export function overview(appid: number): any {
	return appStore()?.GetAppOverviewByAppID(appid) ?? null;
}

export async function uiMode(): Promise<number | string> {
	try {
		return await SC.UI.GetUIMode();
	} catch (e) {
		return String(e);
	}
}
