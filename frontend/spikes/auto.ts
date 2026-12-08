import { callJson, record, step } from './report';
import { SC, SHORTCUT_APP_TYPE, accountId, allApps, appStore, isOwnedGame, uiMode, waitForApps } from './steam';

// Checks that change nothing in Steam: they only read state and fetch URLs.

const SGDB_THUMB = 'https://cdn2.steamgriddb.com/thumb/7668636048c4fbe8df8ffb388679e933.jpg';
const STEAM_CDN = 'https://shared.steamstatic.com/store_item_assets/steam/apps/620/library_600x900.jpg';
const GOGDB = 'https://gamesdb.gog.com/platforms/steam/external_releases/620';
const SGDB_API = 'https://www.steamgriddb.com/api/v2/search/autocomplete/portal';

async function probeFetch(url: string) {
	const t = performance.now();
	try {
		const r = await fetch(url);
		const blob = await r.blob();
		return { ok: r.ok, status: r.status, type: r.headers.get('content-type'), size: blob.size, ms: Math.round(performance.now() - t) };
	} catch (e) {
		return { ok: false, error: String(e), ms: Math.round(performance.now() - t) };
	}
}

function where(obj: any, name: string) {
	if (!obj) return 'no object';
	if (Object.prototype.hasOwnProperty.call(obj, name)) return 'own';
	let p = Object.getPrototypeOf(obj);
	for (let depth = 1; p; depth++, p = Object.getPrototypeOf(p)) {
		if (Object.prototype.hasOwnProperty.call(p, name)) return `prototype depth ${depth}`;
	}
	return 'missing';
}

function iconInfo(ov: any) {
	const store = appStore();
	const safe = (fn: () => unknown) => {
		try {
			return fn();
		} catch (e) {
			return String(e);
		}
	};
	return {
		appid: ov.appid,
		name: ov.display_name,
		app_type: ov.app_type,
		icon_hash: ov.icon_hash,
		has_icon_data: !!ov.icon_data,
		local_cache_version: ov.local_cache_version,
		icon_url: safe(() => String(store.GetIconURLForApp(ov)).slice(0, 160)),
		cached_icon_urls: safe(() => store.GetCachedIconURLsForApp?.(ov)),
	};
}

export async function runAutoChecks() {
	const appsReadyAfter = performance.now();
	const appsCount = await waitForApps();
	await step('env', async () => {
		const store = appStore();
		return {
			appsReadyMs: Math.round(performance.now() - appsReadyAfter),
			href: location.href,
			ua: navigator.userAgent,
			uiMode: await uiMode(),
			appStore: !!store,
			methods: Object.fromEntries(
				['GetIconURLForApp', 'GetCachedIconURLsForApp', 'GetAppOverviewByAppID', 'GetCustomVerticalCapsuleURLs'].map((n) => [n, where(store, n)]),
			),
			appStoreSymbols: Object.getOwnPropertySymbols(store ?? {}).map((s) => s.toString()),
			apps: appsCount,
			steamClientApps: Object.fromEntries(
				['SetShortcutIcon', 'SetCustomArtworkForApp', 'ClearCustomArtworkForApp', 'SetCustomLogoPositionForApp', 'RequestIconDataForApp'].map((n) => [n, typeof SC?.Apps?.[n]]),
			),
		};
	});

	await step('ffi_ts_to_lua', async () => {
		const t = performance.now();
		const r = await callJson(backend.spike_ping('hello'));
		return { ms: Math.round(performance.now() - t), ...r };
	});

	await step('icon_urls', () => {
		const apps = allApps();
		const games = apps.filter(isOwnedGame).slice(0, 3);
		const shortcuts = apps.filter((a) => a.app_type === SHORTCUT_APP_TYPE).slice(0, 2);
		return { games: games.map(iconInfo), shortcuts: shortcuts.map(iconInfo) };
	});

	await step('customimages', async () => {
		const grid = await callJson(backend.spike_grid_files(accountId()));
		const icon = grid.icons?.[0];
		const capsule = grid.capsules?.[0];
		return {
			grid: { dir_exists: grid.exists, total: grid.total, icons: grid.icons?.length, capsules: grid.capsules?.length },
			capsule: capsule ? { file: capsule, fetch: await probeFetch(`/customimages/${capsule}`) } : null,
			icon: icon ? { file: icon, fetch: await probeFetch(`/customimages/${icon}`), fetch_v: await probeFetch(`/customimages/${icon}?v=1`) } : null,
		};
	});

	await step('cors', async () => ({
		sgdb_cdn_thumb: await probeFetch(SGDB_THUMB),
		steam_cdn: await probeFetch(STEAM_CDN),
		gogdb_api: await probeFetch(GOGDB),
		sgdb_api_no_key: await probeFetch(SGDB_API),
	}));

	// Lua calls the frontend once Steam's UI is up; its result lands in the backend notes.
	setTimeout(() => {
		step('ffi_lua_to_ts', async () => (await callJson(backend.spike_ping('notes'))).notes);
	}, 8000);
}

/** Called from Lua in on_frontend_loaded. */
export function noteFromLua(a: string, b: number) {
	record('ffi_lua_to_ts_received', { a, b });
	return { received: true, a, b };
}
