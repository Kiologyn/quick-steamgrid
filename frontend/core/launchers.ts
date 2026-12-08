// Which store a non-Steam shortcut launches, from its target and launch options.
// No imports: unit-tested directly. Platform names are GOG GamesDB's.

export interface LauncherGame {
	platform: 'steam' | 'epic' | 'gog' | 'origin' | 'uplay' | 'battlenet';
	id: string;
}

const RULES: { platform: LauncherGame['platform']; re: RegExp; map?: (id: string) => string }[] = [
	{ platform: 'steam', re: /steam:\/\/(?:rungameid|run|launch)\/(\d+)/i },
	// com.epicgames.launcher://apps/<namespace>%3A<catalog>%3A<AppName>?action=launch, or just <AppName>
	{ platform: 'epic', re: /com\.epicgames\.launcher:\/\/apps\/([^?&\s"]+)/i, map: (id) => decodeURIComponent(id).split(':').pop() ?? id },
	{ platform: 'gog', re: /\/gameId=(\d+)/i },
	{ platform: 'gog', re: /goggalaxy:\/\/openGameView\/(\d+)/i },
	{ platform: 'origin', re: /origin2?:\/\/(?:game\/launch\?offerIds=|launchgame\/)([^&\s"]+)/i, map: (id) => decodeURIComponent(id).split(',')[0] },
	{ platform: 'uplay', re: /uplay:\/\/launch\/(\d+)/i },
	{ platform: 'battlenet', re: /battlenet:\/\/([a-z0-9]+)/i },
];

export function parseLauncher(exe: string, launch: string): LauncherGame | null {
	const text = `${exe ?? ''} ${launch ?? ''}`;
	for (const rule of RULES) {
		const m = rule.re.exec(text);
		if (m) {
			const id = (rule.map ? rule.map(m[1]) : m[1]).trim();
			if (id) return { platform: rule.platform, id };
		}
	}
	return null;
}
