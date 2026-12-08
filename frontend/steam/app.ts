// Access to Steam's own objects. Everything here depends on Steam internals and
// may break after a Steam update, so callers must cope with null.

export const SteamClient: any = (window as any).SteamClient;

export const SHORTCUT_APP_TYPE = 1073741824;
export const EUIMODE_GAMEPAD = 4;

export function appStore(): any {
	return (window as any).appStore ?? null;
}

export function overview(appid: number): any {
	try {
		return appStore()?.GetAppOverviewByAppID(appid) ?? null;
	} catch {
		return null;
	}
}

export function appName(appid: number): string {
	return String(overview(appid)?.display_name ?? appid).trim();
}

export function isShortcut(appid: number): boolean {
	return overview(appid)?.app_type === SHORTCUT_APP_TYPE;
}

export async function uiMode(): Promise<number | null> {
	try {
		return await SteamClient.UI.GetUIMode();
	} catch {
		return null;
	}
}

/** Steam's UI language as a short code: "russian" → "ru". */
export function steamLanguage(): string {
	const lang = new URLSearchParams(location.search).get('LANGUAGE') ?? '';
	return lang === 'russian' ? 'ru' : 'en';
}

export function openInBrowser(url: string) {
	try {
		SteamClient.System.OpenInSystemBrowser(url);
	} catch {
		window.open(url, '_blank');
	}
}
