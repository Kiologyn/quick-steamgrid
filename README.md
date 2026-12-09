# Quick SteamGrid

A [Millennium](https://steambrew.app) plugin for the Steam client that sets artwork and icons for the games in your library: covers, wide covers, backgrounds, logos and icons, from [SteamGridDB](https://www.steamgriddb.com) or from official sources.

> **Beta.** Things may still break. Every change the plugin makes can be undone from its history.

## Install

1. Install [Millennium](https://steambrew.app) 3.7 or newer.
2. Download `com.kiologyn.quick-steamgrid.star` from the [latest release](https://github.com/Kiologyn/quick-steamgrid/releases).
3. Put it in `Steam\millennium\plugins\` (usually `C:\Program Files (x86)\Steam\millennium\plugins\`).
4. Restart Steam, then turn on **Quick SteamGrid** in Millennium's settings → Plugins.
5. Open the plugin's settings and paste your SteamGridDB API key. It is free: sign in at SteamGridDB and copy it from [Preferences → API](https://www.steamgriddb.com/profile/preferences/api).

Without a key the plugin still sets official artwork and your own files.

## How to use

Right-click a game in the library (or press the menu button on it in Big Picture) and open **Quick SteamGrid**:

- **Artwork…** opens the artwork window.
- **Auto**, **Add missing** and **Reset** work right away, without a window. **Auto** sets the official artwork and the best SteamGridDB images where there is none, replacing your own; **Add missing** adds only what the game lacks; **Reset** removes your own artwork. The same three buttons are at the top of the artwork window.
- **Bulk…** opens the bulk wizard.
- **Skip in bulk** leaves the game out of bulk artwork.

## Features

- **Artwork window** — tabs for the cover, wide cover, background, logo and icon. Browse SteamGridDB with filters for style, size, adult and humor images; a click applies an image. The window can be resized.
- **Live preview** — see how the cover, background and logo look together on the game page before you apply them. Click a part of the preview to open its tab.
- **Logo position** — move and resize the logo over the background, or go back to the official position.
- **Official artwork** — take the images from Steam, and for non-Steam games find them in Steam or GOG by the game's launch command or its SteamGridDB entry.
- **Your own files** — choose an image file, or paste an image or a link with Ctrl+V.
- **Working icons** — custom icons for Steam games, and real `.ico` icons for non-Steam shortcuts that also show on desktop shortcuts. An optional deep mode writes icons into Steam's own files, so they show even without the plugin.
- **History and undo** — every change is recorded; undo the last one with Ctrl+Z or any earlier one from the history.
- **Bulk artwork** — fill in or replace artwork for all games, Steam games only, non-Steam games only or a collection. Review what was found, untick what you don't want, pause or stop at any time, and undo the whole run with one button.
- **Big Picture and controller** — works in Big Picture mode; switch tabs with LB/RB.
- **Export and import** — save your artwork and the plugin's data to a folder and put them back later.
- **English and Russian** — follows Steam's language, or pick one in the settings.

## Requirements

- Windows
- Steam with [Millennium](https://steambrew.app) 3.7 or newer
- A free SteamGridDB API key for SteamGridDB images (optional)

Quick SteamGrid is not affiliated with Valve, SteamGridDB or GOG.

## License

[MIT](LICENSE)
