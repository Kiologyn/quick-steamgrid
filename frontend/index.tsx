import { definePlugin, routerHook } from 'millennium';
import { noteFromLua, runAutoChecks } from './spikes/auto';
import { startIconWatch } from './spikes/icons';
import { installContextMenu } from './spikes/menu';
import { SpikePanel } from './spikes/Panel';
import { step } from './spikes/report';
import { TEST_ROUTE, TestPage, openTestWindow } from './spikes/TestWindow';

/** @ffi */
export function spikeFromLua(a: string, b: number): { received: boolean; a: string; b: number } {
	return noteFromLua(a, b);
}

const PluginIcon = () => (
	<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
		<rect x="3" y="3" width="7" height="10" rx="1" />
		<rect x="14" y="3" width="7" height="6" rx="1" />
		<rect x="14" y="13" width="7" height="8" rx="1" />
		<rect x="3" y="17" width="7" height="4" rx="1" />
	</svg>
);

export default definePlugin(() => {
	// First, so the patch is in place before the library list renders.
	step('icon_watch', () => (startIconWatch(), 'started'));
	step('context_menu_install', () => {
		installContextMenu((appid) => openTestWindow(appid));
		return 'installed';
	});
	step('route_install', () => {
		routerHook.addRoute(TEST_ROUTE, TestPage, { exact: true });
		return 'installed';
	});
	runAutoChecks();

	return {
		icon: <PluginIcon />,
		content: <SpikePanel />,
	};
});
