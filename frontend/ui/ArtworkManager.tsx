import { DialogButton, Dropdown, Focusable, SteamSpinner, Toggle } from 'millennium';
import { useEffect, useMemo, useRef, useState } from 'react';
import { applyArtwork, currentArtwork, resetArtwork } from '../core/artwork';
import { applyIcon, currentIcon, resetIcon, steamHdIconURL } from '../core/icons';
import { ASSETS, DEFAULT_FILTERS, assetDef, type AssetKind, type Filters } from '../core/assets';
import { saveGame, savedGame, useSettings } from '../core/settings';
import { t, useLanguage, type Key } from '../i18n';
import { api, type SgdbGame, type SgdbImage } from '../sgdb/api';
import { appName, isShortcut } from '../steam/app';
import { ACCENT, Message, errorText } from './common';
import { GamePicker } from './GamePicker';
import { ImageGrid } from './ImageGrid';
import { KeyField } from './KeyField';

const BUMPER_LEFT = 5; // GamepadButton.BUMPER_LEFT
const BUMPER_RIGHT = 6;

type Status = { text: string; error?: boolean };

/** A short message in the footer instead of a Steam notification; clears itself. */
function useStatus() {
	const [status, setStatus] = useState<Status | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	const show = (s: Status) => {
		clearTimeout(timer.current);
		setStatus(s);
		timer.current = setTimeout(() => setStatus(null), s.error ? 8000 : 3000);
	};
	return [status, show] as const;
}

type GameState = { status: 'loading' } | { status: 'found'; game: SgdbGame } | { status: 'pick'; reason?: string } | { status: 'error'; error: string };

/** Finds the SteamGridDB game: the saved choice, else by Steam ID, else the best name match. */
function useSgdbGame(appid: number, hasKey: boolean) {
	const [state, setState] = useState<GameState>({ status: 'loading' });
	const [attempt, setAttempt] = useState(0);
	useEffect(() => {
		if (!hasKey) return undefined;
		let cancelled = false;
		const set = (s: GameState) => !cancelled && setState(s);
		(async () => {
			set({ status: 'loading' });
			const saved = savedGame(appid);
			if (saved) return set({ status: 'found', game: saved });
			if (!isShortcut(appid)) {
				const r = await api.gameForSteam(appid);
				if (r.ok) return set({ status: 'found', game: r.game });
				if (r.error !== 'not_found') return set({ status: 'error', error: r.error });
			}
			const s = await api.search(appName(appid));
			if (!s.ok) return set({ status: 'error', error: s.error });
			if (s.games.length) return set({ status: 'found', game: s.games[0] });
			set({ status: 'pick', reason: t('game.notFound') });
		})();
		return () => {
			cancelled = true;
		};
	}, [appid, hasKey, attempt]);
	return { state, setState, retry: () => setAttempt((n) => n + 1) };
}

/** Keeps the popup's title-bar drag area from swallowing clicks on controls under it. */
const NO_DRAG = { WebkitAppRegion: 'no-drag' } as React.CSSProperties;

function Tabs({ active, onChange, children }: { active: AssetKind; onChange: (k: AssetKind) => void; children?: React.ReactNode }) {
	return (
		<Focusable flow-children="row" style={{ display: 'flex', alignItems: 'center', gap: 4, borderBottom: '1px solid rgba(255,255,255,0.1)', ...NO_DRAG }}>
			{ASSETS.map((a) => (
				<DialogButton
					key={a.kind}
					onClick={() => onChange(a.kind)}
					style={{
						width: 'auto',
						minWidth: 0,
						padding: '6px 18px',
						background: 'transparent',
						borderRadius: 0,
						boxShadow: 'none',
						color: active === a.kind ? '#fff' : '#8b929a',
						borderBottom: `2px solid ${active === a.kind ? ACCENT : 'transparent'}`,
					}}
				>
					{t(`asset.${a.kind}` as Key)}
				</DialogButton>
			))}
			<div style={{ flex: 1 }} />
			{children}
		</Focusable>
	);
}

function FilterBar({ kind, filters, onChange }: { kind: AssetKind; filters: Filters; onChange: (f: Filters) => void }) {
	const def = assetDef(kind);
	const styles = [{ data: '', label: t('filter.any') }, ...def.styles.map((s) => ({ data: s, label: t(`style.${s}` as Key) }))];
	const sizes = def.dimensions.map((d) => ({ data: d, label: d ? d.replace('x', '×') : t('filter.any') }));
	const label = (text: string) => <span style={{ color: '#8b929a', fontSize: 12, whiteSpace: 'nowrap' }}>{text}</span>;
	return (
		<Focusable flow-children="row" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '10px 0' }}>
			{label(t('filter.style'))}
			<div style={{ minWidth: 170 }}>
				<Dropdown rgOptions={styles} selectedOption={filters.style} onChange={(o) => onChange({ ...filters, style: o.data })} />
			</div>
			{sizes.length > 1 && (
				<>
					{label(t('filter.size'))}
					<div style={{ minWidth: 140 }}>
						<Dropdown rgOptions={sizes} selectedOption={filters.dimension} onChange={(o) => onChange({ ...filters, dimension: o.data })} />
					</div>
				</>
			)}
			<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
				{label(t('filter.nsfw'))}
				<Toggle value={filters.nsfw} onChange={(v) => onChange({ ...filters, nsfw: v })} />
			</div>
			<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
				{label(t('filter.humor'))}
				<Toggle value={filters.humor} onChange={(v) => onChange({ ...filters, humor: v })} />
			</div>
		</Focusable>
	);
}

export function ArtworkManager({ appid }: { appid: number }) {
	useLanguage();
	const settings = useSettings();
	const hasKey = !!settings?.hasKey;
	const { state: game, setState: setGame, retry } = useSgdbGame(appid, hasKey);
	const [kind, setKind] = useState<AssetKind>('capsule');
	const defaults = useMemo(() => ({ ...DEFAULT_FILTERS, nsfw: !!settings?.nsfw, humor: !!settings?.humor }), [settings?.nsfw, settings?.humor]);
	const [filters, setFilters] = useState<Partial<Record<AssetKind, Filters>>>({});
	// The selection is kept per tab, so coming back to a tab keeps it.
	const [selection, setSelection] = useState<Partial<Record<AssetKind, SgdbImage | null>>>({});
	const [focusRequest, setFocusRequest] = useState(0);
	const [busy, setBusy] = useState(false);
	const [version, setVersion] = useState(0);
	const [picking, setPicking] = useState(false);
	const [status, showStatus] = useStatus();

	const def = assetDef(kind);
	const shortcut = isShortcut(appid);
	const icon = kind === 'icon';
	const current = useMemo(() => (def.type === 4 ? currentIcon(appid) : currentArtwork(appid, def.type, shortcut)), [appid, icon, def.type, shortcut, version]);
	const f = filters[kind] ?? defaults;

	// Steam's own icon in its best size, as an extra card on the Icon tab.
	const [steamIcon, setSteamIcon] = useState<SgdbImage | null>(null);
	useEffect(() => {
		let live = true;
		if (icon && hasKey && !shortcut && !steamIcon)
			steamHdIconURL(appid).then(
				(url) =>
					live &&
					url &&
					setSteamIcon({ id: -1, url, thumb: url, width: 0, height: 0, style: 'official', mime: 'image/x-icon', nsfw: false, humor: false, score: 0, upvotes: 0, downvotes: 0, author: 'Steam' }),
			);
		return () => {
			live = false;
		};
	}, [icon, hasKey, shortcut, appid]);
	const extra = icon && steamIcon ? [{ image: steamIcon, label: t('grid.steamIcon') }] : [];
	const selected = selection[kind] ?? null;
	const setSelected = (img: SgdbImage | null) => setSelection((all) => ({ ...all, [kind]: img }));

	useEffect(() => setSelection({}), [game.status === 'found' ? game.game.id : 0]);

	const apply = async (img: SgdbImage) => {
		setBusy(true);
		try {
			if (icon) await applyIcon(appid, img.url);
			else await applyArtwork(appid, def.type, img.url);
			showStatus({ text: t('status.applied', { asset: t(`asset.${kind}` as Key) }) });
		} catch (e) {
			showStatus({ text: t('status.failed', { error: errorText(e instanceof Error ? e.message : String(e)) }), error: true });
		}
		// Steam updates the custom image a moment after the call returns.
		setTimeout(() => setVersion((v) => v + 1), 800);
		setBusy(false);
	};

	const reset = async () => {
		setBusy(true);
		try {
			if (icon) await resetIcon(appid);
			else await resetArtwork(appid, def.type);
			showStatus({ text: t('status.reset', { asset: t(`asset.${kind}` as Key) }) });
		} catch (e) {
			showStatus({ text: t('status.failed', { error: errorText(e instanceof Error ? e.message : String(e)) }), error: true });
		}
		setTimeout(() => setVersion((v) => v + 1), 800);
		setBusy(false);
	};

	const pick = (g: SgdbGame) => {
		saveGame(appid, g);
		setGame({ status: 'found', game: g });
		setPicking(false);
	};

	const found = game.status === 'found' && hasKey && !picking;

	// LB / RB switch tabs, like Steam's own tabbed pages.
	const onButtonDown = (e: CustomEvent<{ button: number }>) => {
		if (!found) return;
		const step = e.detail?.button === BUMPER_LEFT ? -1 : e.detail?.button === BUMPER_RIGHT ? 1 : 0;
		if (!step) return;
		const i = ASSETS.findIndex((a) => a.kind === kind);
		setKind(ASSETS[(i + step + ASSETS.length) % ASSETS.length].kind);
		// Move the focus into the new tab's grid, onto its selected image.
		setFocusRequest((n) => n + 1);
	};

	const openPicker = () => setPicking(true);

	let body: React.ReactNode;
	if (!settings) body = <SteamSpinner />;
	else if (!hasKey)
		body = (
			<div style={{ maxWidth: 640, margin: '24px auto' }}>
				<Message>{t('error.no_key')}</Message>
				<KeyField />
			</div>
		);
	else if (picking || game.status === 'pick')
		body = (
			<>
				{game.status === 'pick' && game.reason && <Message>{game.reason}</Message>}
				<GamePicker initial={appName(appid)} onPick={pick} onCancel={game.status === 'found' ? () => setPicking(false) : undefined} />
			</>
		);
	else if (game.status === 'loading') body = <SteamSpinner />;
	else if (game.status === 'error')
		body = (
			<Message>
				{errorText(game.error)}{' '}
				<DialogButton style={{ width: 'auto', display: 'inline-block', marginLeft: 8 }} onClick={retry}>
					{t('error.retry')}
				</DialogButton>
			</Message>
		);
	else
		body = (
			<>
				<FilterBar kind={kind} filters={f} onChange={(nf) => setFilters((all) => ({ ...all, [kind]: nf }))} />
					{icon && <div style={{ color: '#8b929a', fontSize: 12, paddingBottom: 8 }}>{t(shortcut ? 'icon.noteShortcut' : 'icon.noteGame')}</div>}
				<div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
					<ImageGrid
						def={def}
						gameId={game.game.id}
						filters={f}
						current={current}
						extra={extra}
						selected={selected}
						onSelect={setSelected}
						focusRequest={focusRequest}
						onApply={apply}
						onResetFilters={() => setFilters((all) => ({ ...all, [kind]: defaults }))}
					/>
				</div>
			</>
		);

	return (
		<Focusable
			flow-children="column"
			onButtonDown={onButtonDown}
			actionDescriptionMap={found ? ({ [BUMPER_LEFT]: t('tabs.prev'), [BUMPER_RIGHT]: t('tabs.next') } as any) : undefined}
			style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: 4 }}
		>
			<div style={{ display: 'flex', alignItems: 'baseline', gap: 16, flexWrap: 'wrap' }}>
				<div style={{ fontSize: 22, fontWeight: 600, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{appName(appid)}</div>
			</div>
			{found && (
				<Tabs active={kind} onChange={setKind}>
					<span style={{ color: '#8b929a', fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
						{t('window.game')}: <span style={{ color: '#dfe3e6' }}>{game.game.name}</span>
					</span>
					<DialogButton style={{ width: 'auto', minWidth: 0, padding: '4px 14px', marginLeft: 8, marginBottom: 4 }} onClick={openPicker}>
						{t('window.changeGame')}
					</DialogButton>
				</Tabs>
			)}
			{body}
			{found && (
				<Focusable
					flow-children="row"
					style={{ display: 'flex', alignItems: 'center', gap: 12, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,0.1)' }}
				>
					<div style={{ flex: 1, minWidth: 0, color: status ? (status.error ? '#ff7b7b' : '#8fd18f') : '#8b929a', fontSize: 13 }}>
						{status
							? status.text
							: selected
							? [
									selected.width ? `${selected.width}×${selected.height}` : '',
									t(`style.${selected.style}` as Key) || selected.style,
									t('footer.author', { author: selected.author ?? '?' }),
								]
									.filter(Boolean)
									.join(' · ')
							: t('footer.nothing')}
					</div>
					<DialogButton style={{ width: 'auto' }} disabled={busy || !current.custom} onClick={reset}>
						{t('footer.reset')}
					</DialogButton>
					<DialogButton style={{ width: 'auto', minWidth: 140 }} disabled={busy || !selected} onClick={() => selected && apply(selected)}>
						{busy ? t('footer.applying') : t('footer.apply')}
					</DialogButton>
				</Focusable>
			)}
		</Focusable>
	);
}
