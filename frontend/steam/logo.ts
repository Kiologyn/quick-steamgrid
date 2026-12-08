import { SteamClient, overview } from './app';

// Logo position over the background, the same setting as Steam's own
// "Adjust logo position". Stored by Steam in grid/{appid}.json.

export const LOGO_PINS = ['BottomLeft', 'UpperLeft', 'CenterCenter', 'UpperCenter', 'BottomCenter'] as const;
export type LogoPin = (typeof LOGO_PINS)[number];

export interface LogoPosition {
	pinnedPosition: LogoPin;
	nWidthPct: number;
	nHeightPct: number;
}

export const DEFAULT_LOGO_POSITION: LogoPosition = { pinnedPosition: 'BottomLeft', nWidthPct: 50, nHeightPct: 50 };

const store = () => (window as any).appDetailsStore;

function valid(p: any): p is LogoPosition {
	return !!p && LOGO_PINS.includes(p.pinnedPosition) && p.nWidthPct > 0 && p.nWidthPct <= 100 && p.nHeightPct > 0 && p.nHeightPct <= 100;
}

/** Steam's official position for the game, if it has one. */
export function officialLogoPosition(appid: number): LogoPosition | null {
	try {
		const p = store()?.GetAppDetails?.(appid)?.libraryAssets?.logoPosition;
		return valid(p) ? { ...p } : null;
	} catch {
		return null;
	}
}

/** The position the library uses now: the user's, else the official one. */
export function logoPosition(appid: number): LogoPosition | null {
	try {
		const ov = overview(appid);
		const custom = ov ? store()?.GetCustomLogoPosition?.(ov) : null;
		const p = custom?.logoPosition ?? custom;
		if (valid(p)) return { ...p };
	} catch {
		// fall back to the official one
	}
	return officialLogoPosition(appid);
}

export async function saveLogoPosition(appid: number, pos: LogoPosition) {
	const ov = overview(appid);
	const s = store();
	if (ov && s?.SaveCustomLogoPosition) await s.SaveCustomLogoPosition(ov, pos);
	else await SteamClient.Apps.SetCustomLogoPositionForApp(appid, JSON.stringify({ nVersion: 1, logoPosition: pos }));
}

export async function clearLogoPosition(appid: number) {
	const ov = overview(appid);
	const s = store();
	if (ov && s?.ClearCustomLogoPosition) await s.ClearCustomLogoPosition(ov);
}
