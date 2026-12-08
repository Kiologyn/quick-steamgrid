// Artwork types and their SteamGridDB search options. No imports: unit-tested directly.

/** Steam's ELibraryAssetType values for SetCustomArtworkForApp. */
export const AssetType = { Capsule: 0, Hero: 1, Logo: 2, Header: 3 } as const;
export type AssetType = (typeof AssetType)[keyof typeof AssetType];

export type AssetKind = 'capsule' | 'header' | 'hero' | 'logo';

export interface AssetDef {
	kind: AssetKind;
	type: AssetType;
	/** SteamGridDB endpoint: /{endpoint}/game/{id}. */
	endpoint: 'grids' | 'heroes' | 'logos';
	/** Width / height of the preview card. */
	aspect: number;
	styles: string[];
	/** Sizes offered in the filter; the first entry ("") means all of `allDimensions`. */
	dimensions: string[];
	/** What "any size" sends: grids are shared by covers and headers, so it is never empty for them. */
	allDimensions: string[];
}

export const ASSETS: AssetDef[] = [
	{
		kind: 'capsule',
		type: AssetType.Capsule,
		endpoint: 'grids',
		aspect: 2 / 3,
		styles: ['alternate', 'blurred', 'white_logo', 'material', 'no_logo'],
		dimensions: ['', '600x900', '342x482', '660x930'],
		allDimensions: ['600x900', '342x482', '660x930'],
	},
	{
		kind: 'header',
		type: AssetType.Header,
		endpoint: 'grids',
		aspect: 460 / 215,
		styles: ['alternate', 'blurred', 'white_logo', 'material', 'no_logo'],
		dimensions: ['', '920x430', '460x215'],
		allDimensions: ['920x430', '460x215'],
	},
	{
		kind: 'hero',
		type: AssetType.Hero,
		endpoint: 'heroes',
		aspect: 1920 / 620,
		styles: ['alternate', 'blurred', 'material'],
		dimensions: ['', '1920x620', '3840x1240', '1600x650'],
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
];

export function assetDef(kind: AssetKind): AssetDef {
	return ASSETS.find((a) => a.kind === kind)!;
}

export interface Filters {
	style: string;
	dimension: string;
	nsfw: boolean;
	humor: boolean;
}

export const DEFAULT_FILTERS: Filters = { style: '', dimension: '', nsfw: false, humor: false };

/** Query parameters for /{endpoint}/game/{id}; the backend adds the page. */
export function searchParams(def: AssetDef, f: Filters): Record<string, string> {
	const p: Record<string, string> = {
		types: 'static',
		mimes: def.kind === 'logo' ? 'image/png,image/webp' : 'image/png,image/jpeg,image/webp',
		nsfw: f.nsfw ? 'any' : 'false',
		humor: f.humor ? 'any' : 'false',
		epilepsy: 'false',
	};
	if (f.style && def.styles.includes(f.style)) p.styles = f.style;
	const dims = f.dimension && def.dimensions.includes(f.dimension) ? [f.dimension] : def.allDimensions;
	if (dims.length) p.dimensions = dims.join(',');
	return p;
}
