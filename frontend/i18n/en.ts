// English strings: the source of keys. ru.ts must have the same keys (checked by tests).

export const en = {
	'menu.artwork': 'Artwork…',

	'asset.capsule': 'Cover',
	'asset.header': 'Wide cover',
	'asset.hero': 'Background',
	'asset.logo': 'Logo',
	'asset.icon': 'Icon',

	'icon.noteGame': 'Steam has no setting for the icons of its games: the plugin shows this icon everywhere in Steam while it is enabled. Windows shortcuts keep the old one.',
	'icon.noteShortcut': 'The icon is saved as an .ico file: Steam and new desktop shortcuts use it.',

	'window.title': 'Artwork — {name}',
	'window.game': 'SteamGridDB game',
	'window.changeGame': 'Change',
	'window.searchGame': 'Game name',
	'window.search': 'Search',
	'window.noGames': 'Nothing found',
	'window.cancel': 'Cancel',
	'window.verified': 'verified',

	'filter.style': 'Style',
	'filter.size': 'Size',
	'filter.any': 'Any',
	'filter.nsfw': 'Adult',
	'filter.humor': 'Humor',

	'style.alternate': 'Alternate',
	'style.blurred': 'Blurred',
	'style.white_logo': 'White logo',
	'style.material': 'Material',
	'style.no_logo': 'No logo',
	'style.official': 'Official',
	'style.white': 'White',
	'style.black': 'Black',
	'style.custom': 'Custom',

	'grid.steamIcon': 'Steam',
	'grid.current': 'Current',
	'grid.default': 'Steam default',
	'grid.count': '{shown} of {total}',
	'grid.more': 'Load more',
	'grid.loading': 'Loading…',
	'grid.empty': 'No images match the filters.',
	'grid.resetFilters': 'Reset filters',

	'footer.nothing': 'Pick an image',
	'footer.author': 'by {author}',
	'footer.apply': 'Apply',
	'footer.applying': 'Applying…',
	'footer.reset': 'Reset to default',

	'status.applied': '{asset} applied',
	'status.reset': '{asset} reset',
	'status.failed': 'Could not apply: {error}',

	'tabs.prev': 'Previous tab',
	'tabs.next': 'Next tab',

	'error.no_key': 'A SteamGridDB API key is needed.',
	'error.unauthorized': 'SteamGridDB did not accept the API key.',
	'error.not_found': 'SteamGridDB has no such game.',
	'error.rate_limited': 'Too many requests to SteamGridDB. Wait a minute and try again.',
	'error.network': 'No connection to SteamGridDB.',
	'error.server': 'SteamGridDB is having problems. Try again later.',
	'error.not_image': 'The file is not an image.',
	'error.no_user': 'Could not find the Steam user folder.',
	'error.write_failed': 'Could not save the file.',
	'error.no_original_icon': 'The original icon is unknown: set it in the shortcut properties.',
	'error.encode_failed': 'Could not convert the image.',
	'error.unknown': 'Something went wrong ({code}).',
	'error.retry': 'Try again',

	'key.title': 'SteamGridDB API key',
	'key.description': 'Free: sign in on SteamGridDB, open Preferences → API and generate a key.',
	'key.get': 'Get a key',
	'key.check': 'Check',
	'key.save': 'Save',
	'key.checking': 'Checking…',
	'key.ok': 'The key works.',
	'key.saved': 'Saved.',

	'settings.language': 'Language',
	'settings.language.auto': 'As in Steam',
	'settings.searchDefaults': 'Search',
	'settings.nsfw': 'Show adult images',
	'settings.deepIcons': 'Replace icons in Steam files too',
	'settings.deepIcons.description': 'For Steam games: also writes the icon into the Steam cache and the .ico of Windows shortcuts, so it shows without the plugin and on the desktop. Steam may restore its files; the plugin rewrites them at start. Turning this off gives Steam its files back.',
	'settings.humor': 'Show humor images',
	'settings.about': 'Open the artwork window from a game’s context menu: “{item}”.',

	'game.notFound': 'This game is not on SteamGridDB under its Steam ID. Pick it by name.',
} as const;

export type Key = keyof typeof en;
