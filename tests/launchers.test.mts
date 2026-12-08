import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLauncher } from '../frontend/core/launchers.ts';

test('Epic: the app name, also from namespace:catalog:name', () => {
	assert.deepEqual(parseLauncher('"com.epicgames.launcher://apps/Fortnite?action=launch&silent=true"', ''), { platform: 'epic', id: 'Fortnite' });
	assert.deepEqual(parseLauncher('explorer.exe', 'com.epicgames.launcher://apps/fn%3A4fe75bbc%3AFortnite?action=launch'), { platform: 'epic', id: 'Fortnite' });
});

test('GOG Galaxy game id', () => {
	assert.deepEqual(parseLauncher('"C:\\Program Files (x86)\\GOG Galaxy\\GalaxyClient.exe"', '/command=runGame /gameId=1207658924 /path="C:\\Games\\Witcher"'), {
		platform: 'gog',
		id: '1207658924',
	});
});

test('Ubisoft, EA, Battle.net and Steam links', () => {
	assert.deepEqual(parseLauncher('uplay://launch/635/0', ''), { platform: 'uplay', id: '635' });
	assert.deepEqual(parseLauncher('origin2://game/launch?offerIds=OFB-EAST:109552316,OFB-X&autoDownload=1', ''), { platform: 'origin', id: 'OFB-EAST:109552316' });
	assert.deepEqual(parseLauncher('battlenet://Pro', ''), { platform: 'battlenet', id: 'Pro' });
	assert.deepEqual(parseLauncher('steam://rungameid/620', ''), { platform: 'steam', id: '620' });
});

test('a plain exe is unknown', () => {
	assert.equal(parseLauncher('"C:\\Emu\\yuzu.exe"', '-f -g "zelda.nsp"'), null);
	assert.equal(parseLauncher('', ''), null);
});
