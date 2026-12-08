import { definePlugin, routerHook } from 'millennium';
import { loadIcons } from './core/icons';
import { loadSettings } from './core/settings';
import { appName } from './steam/app';
import { installContextMenu } from './steam/contextMenu';
import { installIconOverrides } from './steam/icons';
import { Page, ROUTE, openWindow, setPageRenderer } from './steam/window';
import { ArtworkManager } from './ui/ArtworkManager';
import { SettingsPage } from './ui/Settings';

const PluginIcon = () => (
	<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
		<rect x="3" y="3" width="7" height="10" rx="1" />
		<rect x="14" y="3" width="7" height="6" rx="1" />
		<rect x="14" y="13" width="7" height="8" rx="1" />
		<rect x="3" y="17" width="7" height="4" rx="1" />
	</svg>
);

function openArtwork(appid: number) {
	openWindow(appid, `Quick SteamGrid — ${appName(appid)}`, <ArtworkManager appid={appid} />);
}

export default definePlugin(() => {
	// Icons first: Steam asks for them as soon as the library list renders.
	try {
		installIconOverrides();
		loadIcons();
	} catch (e) {
		console.error('[Quick SteamGrid] icon overrides not installed', e);
	}
	loadSettings();

	setPageRenderer((appid) => <ArtworkManager appid={appid} />);
	routerHook.addRoute(ROUTE, Page, { exact: true });

	try {
		installContextMenu(openArtwork);
	} catch (e) {
		// A Steam update moved the menu: the rest of the plugin still works.
		console.error('[Quick SteamGrid] context menu not installed', e);
	}

	return {
		icon: <PluginIcon />,
		content: <SettingsPage />,
	};
});
