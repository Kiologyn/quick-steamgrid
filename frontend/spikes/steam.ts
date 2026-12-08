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

export function allApps(): any[] {
	const all = (window as any).collectionStore?.allAppsCollection?.allApps;
	return Array.isArray(all) ? all : [];
}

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
