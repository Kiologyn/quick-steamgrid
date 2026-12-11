// Artwork types and their SteamGridDB search options. No imports: unit-tested directly.

/**
 * Steam's ELibraryAssetType values. SetCustomArtworkForApp takes 0–3 only: icons
 * (4) go through the plugin's own path (core/icons.ts).
 */
export const AssetType = { Capsule: 0, Hero: 1, Logo: 2, Header: 3, Icon: 4 } as const;
export type AssetType = (typeof AssetType)[keyof typeof AssetType];

export type AssetKind = 'capsule' | 'header' | 'hero' | 'logo' | 'icon';

export interface AssetDef {
	kind: AssetKind;
	type: AssetType;
	/** SteamGridDB endpoint: /{endpoint}/game/{id}. */
	endpoint: 'grids' | 'heroes' | 'logos' | 'icons';
	/** Width / height of the preview card. */
	aspect: number;
	styles: string[];
	/** Sizes offered in the filter, all that SteamGridDB knows; the first entry ("") means all of `allDimensions`. */
	dimensions: string[];
	/**
	 * What "any size" sends. Grids are shared by covers and headers, so it is never empty
	 * for them, and leaves out the square ones: those fit neither and are shown on request.
	 */
	allDimensions: string[];
}

/** An icon's size is one number; an .ico matches when it has that size inside. */
const ICON_SIZES = [
	1024, 768, 512, 310, 256, 194, 192, 180, 160, 152, 150, 144, 128, 120, 114, 100, 96, 90, 80, 76, 72, 64, 60, 57, 56, 54, 48, 40, 35, 32, 28, 24, 20, 16, 14, 10, 8,
];

export const ASSETS: AssetDef[] = [
	{
		kind: 'capsule',
		type: AssetType.Capsule,
		endpoint: 'grids',
		aspect: 2 / 3,
		styles: ['alternate', 'blurred', 'white_logo', 'material', 'no_logo'],
		dimensions: ['', '600x900', '660x930', '342x482', '1024x1024', '512x512'],
		allDimensions: ['600x900', '342x482', '660x930'],
	},
	{
		kind: 'header',
		type: AssetType.Header,
		endpoint: 'grids',
		aspect: 460 / 215,
		styles: ['alternate', 'blurred', 'white_logo', 'material', 'no_logo'],
		dimensions: ['', '920x430', '460x215', '1024x1024', '512x512'],
		allDimensions: ['920x430', '460x215'],
	},
	{
		kind: 'hero',
		type: AssetType.Hero,
		endpoint: 'heroes',
		aspect: 1920 / 620,
		styles: ['alternate', 'blurred', 'material'],
		dimensions: ['', '3840x1240', '1920x620', '1600x650'],
		allDimensions: [],
	},
	{
		kind: 'logo',
		type: AssetType.Logo,
		endpoint: 'logos',
		aspect: 16 / 9,
		styles: ['official', 'white', 'black', 'custom'],
		dimensions: [''],
		allDimensions: [],
	},
	{
		kind: 'icon',
		type: AssetType.Icon,
		endpoint: 'icons',
		aspect: 1,
		styles: ['official', 'custom'],
		dimensions: ['', ...ICON_SIZES.map(String)],
		allDimensions: [],
	},
];

/** Formats each type accepts from SteamGridDB (icons are often real .ico files). */
const MIMES: Record<AssetKind, string> = {
	capsule: 'image/png,image/jpeg,image/webp',
	header: 'image/png,image/jpeg,image/webp',
	hero: 'image/png,image/jpeg,image/webp',
	logo: 'image/png,image/webp',
	icon: 'image/png,image/vnd.microsoft.icon',
};

/** "600x900" → "600×900"; icons: "256" → "256×256". */
export const sizeLabel = (dimension: string) => (dimension.includes('x') ? dimension.replace('x', '×') : `${dimension}×${dimension}`);

export function assetDef(kind: AssetKind): AssetDef {
	return ASSETS.find((a) => a.kind === kind)!;
}

/** Still images, animated ones, or both; in the order of the settings switch. */
export const MOTIONS = ['static', 'all', 'animated'] as const;
export type Motion = (typeof MOTIONS)[number];

const TYPES: Record<Motion, string> = { static: 'static', all: 'static,animated', animated: 'animated' };

/** Icons are redrawn into an .ico, which cannot move. */
export const canMove = (kind: AssetKind) => kind !== 'icon';

/** SteamGridDB gives animated images a video as their thumbnail. */
export const isVideo = (url: string) => /\.webm(\?|$)/i.test(url);

export interface Filters {
	motion: Motion;
	style: string;
	dimension: string;
	nsfw: boolean;
	humor: boolean;
	/** Images marked as an epilepsy risk; only in the settings, not in the window's filters. */
	epilepsy: boolean;
}

export const DEFAULT_FILTERS: Filters = { motion: 'static', style: '', dimension: '', nsfw: false, humor: false, epilepsy: false };

/** Query parameters for /{endpoint}/game/{id}; the backend adds the page. */
export function searchParams(def: AssetDef, f: Filters): Record<string, string> {
	const p: Record<string, string> = {
		types: canMove(def.kind) ? TYPES[f.motion] : 'static',
		mimes: MIMES[def.kind],
		nsfw: f.nsfw ? 'any' : 'false',
		humor: f.humor ? 'any' : 'false',
		// SteamGridDB ignores this one: the backend leaves the marked images out.
		epilepsy: f.epilepsy ? 'any' : 'false',
	};
	if (f.style && def.styles.includes(f.style)) p.styles = f.style;
	const dims = f.dimension && def.dimensions.includes(f.dimension) ? [f.dimension] : def.allDimensions;
	if (dims.length) p.dimensions = dims.join(',');
	return p;
}
