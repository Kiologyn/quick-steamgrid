import { MenuGroup, MenuItem, MenuSeparator, afterPatch, fakeRenderComponent, findInReactTree, findInTree, findModuleByExport } from 'millennium';
import { t } from '../i18n';

// Adds a "Quick SteamGrid" submenu to a game's context menu (desktop and Big Picture)
// by patching Steam's React menu component, without touching the DOM. The approach
// follows decky-steamgriddb; the code is our own.

const KEY = 'quick-steamgrid-artwork';

function findLibraryContextMenu() {
	const mod = findModuleByExport((e: any) => typeof e === 'function' && e.toString().includes('().LibraryContextMenu'));
	if (!mod) throw new Error('LibraryContextMenu module not found');
	const wrapper = Object.values(mod).find((e: any) => typeof e === 'function' && e.toString().includes('navigator:'));
	if (!wrapper) throw new Error('LibraryContextMenu wrapper not found');
	return fakeRenderComponent(wrapper as any).type;
}

/** Only game menus have a "Play" item with a launch source. */
function isAppMenu(items: any[]) {
	return Array.isArray(items) && items.length > 0 && !!findInReactTree(items, (x: any) => x?.props?.onSelected?.toString().includes('launchSource'));
}

function appidFrom(items: any[], fallback: number) {
	const owner = items.find((x: any) => x?._owner?.pendingProps?.overview?.appid && x._owner.pendingProps.overview.appid !== fallback);
	if (owner) return owner._owner.pendingProps.overview.appid as number;
	const found = findInTree(items, (x: any) => x?.app?.appid, { walkable: ['props', 'children'] });
	return (found?.app?.appid as number) ?? fallback;
}

export interface MenuActions {
	open(appid: number): void;
	originals(appid: number): void;
	fill(appid: number): void;
	resetAll(appid: number): void;
	toggleSkip(appid: number): void;
	isSkipped(appid: number): boolean;
	bulk(appid: number): void;
}

/** Groups: the window, quick actions, bulk. Left out if this Steam build has no separator. */
const separator = () => (typeof MenuSeparator === 'function' || typeof MenuSeparator === 'object' ? <MenuSeparator /> : null);

function entry(appid: number, a: MenuActions) {
	const open = () => a.open(appid);
	if (typeof MenuGroup !== 'function' && typeof MenuGroup !== 'object') {
		// No submenus in this Steam build: only the main item.
		return (
			<MenuItem key={KEY} onSelected={open}>
				Quick SteamGrid: {t('menu.artwork')}
			</MenuItem>
		);
	}
	return (
		<MenuGroup key={KEY} label={t('menu.group')}>
			<MenuItem onSelected={open}>{t('menu.artwork')}</MenuItem>
			{separator()}
			<MenuItem onSelected={() => a.originals(appid)}>{t('menu.originals')}</MenuItem>
			<MenuItem onSelected={() => a.fill(appid)}>{t('menu.fill')}</MenuItem>
			<MenuItem onSelected={() => a.resetAll(appid)}>{t('menu.resetAll')}</MenuItem>
			{separator()}
			<MenuItem onSelected={() => a.bulk(appid)}>{t('menu.bulk')}</MenuItem>
			<MenuItem onSelected={() => a.toggleSkip(appid)}>{a.isSkipped(appid) ? t('menu.unskip') : t('menu.skip')}</MenuItem>
		</MenuGroup>
	);
}

function insert(items: any[], appid: number, actions: MenuActions) {
	const old = items.findIndex((x: any) => x?.key === KEY);
	if (old !== -1) items.splice(old, 1);
	// Right before "Properties…", or at the end if Steam renamed it.
	const props = items.findIndex((item) => findInReactTree(item, (x: any) => x?.onSelected?.toString().includes('AppProperties')));
	items.splice(
		props === -1 ? items.length : props,
		0,
		entry(appid, actions),
	);
}

/** Returns a function that removes the patch. */
export function installContextMenu(actions: MenuActions): () => void {
	const Menu: any = findLibraryContextMenu();
	let inner: any = null;
	const outer = afterPatch(Menu.prototype, 'render', (_: any, component: any) => {
		let appid: number = component?._owner?.pendingProps?.overview?.appid;
		if (!appid) appid = findInTree(component?.props?.children, (x: any) => x?.app?.appid, { walkable: ['props', 'children'] })?.app?.appid;
		if (!inner) {
			inner = afterPatch(component, 'type', (_: any, ret: any) => {
				afterPatch(ret.type.prototype, 'render', (_: any, ret2: any) => {
					const items = ret2?.props?.children?.[0];
					if (isAppMenu(items)) insert(items, appidFrom(items, appid), actions);
					return ret2;
				});
				afterPatch(ret.type.prototype, 'shouldComponentUpdate', ([nextProps]: any, should: any) => {
					if (should === true && isAppMenu(nextProps?.children)) insert(nextProps.children, appidFrom(nextProps.children, appid), actions);
					return should;
				});
				return ret;
			});
		} else if (Array.isArray(component?.props?.children)) {
			insert(component.props.children, appid, actions);
		}
		return component;
	});
	return () => {
		outer.unpatch();
		inner?.unpatch();
	};
}
