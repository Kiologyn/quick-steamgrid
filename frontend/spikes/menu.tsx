import { MenuItem, afterPatch, fakeRenderComponent, findInReactTree, findInTree, findModuleByExport } from 'millennium';
import { record } from './report';

// Adds an item to the game context menu by patching Steam's React component
// (same approach as decky-steamgriddb), without touching the DOM.

const KEY = 'qsg-spike-item';

function findLibraryContextMenu() {
	const mod = findModuleByExport((e: any) => typeof e === 'function' && e.toString().includes('().LibraryContextMenu'));
	if (!mod) throw new Error('module with LibraryContextMenu not found');
	const wrapper = Object.values(mod).find((e: any) => typeof e === 'function' && e.toString().includes('navigator:'));
	if (!wrapper) throw new Error('context menu wrapper (navigator:) not found');
	return fakeRenderComponent(wrapper as any).type;
}

function isAppMenu(items: any[]) {
	return !!items?.length && !!findInReactTree(items, (x: any) => x?.props?.onSelected?.toString().includes('launchSource'));
}

function appidFrom(items: any[], fallback: number) {
	const owner = items.find((x: any) => x?._owner?.pendingProps?.overview?.appid && x._owner.pendingProps.overview.appid !== fallback);
	if (owner) return owner._owner.pendingProps.overview.appid as number;
	const found = findInTree(items, (x: any) => x?.app?.appid, { walkable: ['props', 'children'] });
	return (found?.app?.appid as number) ?? fallback;
}

function splice(items: any[], appid: number, onOpen: (appid: number) => void) {
	const dupe = items.findIndex((x: any) => x?.key === KEY);
	if (dupe !== -1) items.splice(dupe, 1);
	const props = items.findIndex((item) => findInReactTree(item, (x: any) => x?.onSelected?.toString().includes('AppProperties')));
	const at = props === -1 ? items.length : props;
	items.splice(
		at,
		0,
		<MenuItem key={KEY} onSelected={() => onOpen(appid)}>
			Quick SteamGrid: тест
		</MenuItem>,
	);
	record('context_menu_last', { appid, insertedAt: at, total: items.length, foundProperties: props !== -1 });
}

export function installContextMenu(onOpen: (appid: number) => void) {
	const Menu: any = findLibraryContextMenu();
	let inner: any = null;
	const outer = afterPatch(Menu.prototype, 'render', (_: any, component: any) => {
		let appid: number = component?._owner?.pendingProps?.overview?.appid;
		if (!appid) {
			const found = findInTree(component?.props?.children, (x: any) => x?.app?.appid, { walkable: ['props', 'children'] });
			appid = found?.app?.appid;
		}
		if (!inner) {
			inner = afterPatch(component, 'type', (_: any, ret: any) => {
				afterPatch(ret.type.prototype, 'render', (_: any, ret2: any) => {
					const items = ret2?.props?.children?.[0];
					if (isAppMenu(items)) splice(items, appidFrom(items, appid), onOpen);
					return ret2;
				});
				afterPatch(ret.type.prototype, 'shouldComponentUpdate', ([nextProps]: any, should: any) => {
					if (should === true && isAppMenu(nextProps?.children)) splice(nextProps.children, appidFrom(nextProps.children, appid), onOpen);
					return should;
				});
				return ret;
			});
		} else if (Array.isArray(component?.props?.children)) {
			splice(component.props.children, appid, onOpen);
		}
		return component;
	});
	return () => {
		outer.unpatch();
		inner?.unpatch();
	};
}
