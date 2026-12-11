import { DialogButton, Dropdown, Focusable, SteamSpinner, Toggle } from 'millennium';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ALL_KINDS, applyImage, resetAll, resetImage, undoEntry, undoLast } from '../core/actions';
import { currentArtwork } from '../core/artwork';
import { ASSETS, DEFAULT_FILTERS, MOTIONS, assetDef, canMove, isVideo, type AssetKind, type Filters } from '../core/assets';
import { resolveGame } from '../core/games';
import { currentIcon } from '../core/icons';
import { findOriginals, type Originals } from '../core/originals';
import { autoArtwork, fillMissing } from '../core/quick';
import { saveGame, useSettings } from '../core/settings';
import { blobToDataUrl } from '../core/source';
import { t, useLanguage, type Key } from '../i18n';
import type { HistoryEntry, SgdbGame, SgdbImage } from '../sgdb/api';
import { EUIMODE_GAMEPAD, appName, isShortcut, uiMode } from '../steam/app';
import { DEFAULT_LOGO_POSITION, logoPosition, officialLogoPosition, saveLogoPosition, type LogoPosition } from '../steam/logo';
import { ACCENT, Message, errorText } from './common';
import { GamePicker } from './GamePicker';
import { HistoryPanel } from './HistoryPanel';
import { BackIcon, EyeIcon, FolderIcon, HistoryIcon, SwapIcon, UndoIcon, WithIcon } from './icons';
import { ImageGrid } from './ImageGrid';
import { KeyField } from './KeyField';
import { LogoEditor } from './LogoEditor';
import { Preview, type PreviewImages } from './Preview';

const BUMPER_LEFT = 5; // GamepadButton.BUMPER_LEFT
const BUMPER_RIGHT = 6;
const PREVIEW_KEY = 'quick-steamgrid.preview';

/** Keeps the popup's title-bar drag area from swallowing clicks on controls under it. */
const NO_DRAG = { WebkitAppRegion: 'no-drag' } as React.CSSProperties;
/** Steam's invisible title bar (z-index 2) covers the top of the window: this lifts controls above it. */
const ABOVE_TITLE_BAR: React.CSSProperties = { ...NO_DRAG, position: 'relative', zIndex: 3 };

/** `info`: nothing changed (red like an error, but not kept as long). */
type Status = { text: string; error?: boolean; info?: boolean; undo?: boolean };

/** A short message in the footer instead of a Steam notification; clears itself. */
function useStatus() {
	const [status, setStatus] = useState<Status | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	const show = (s: Status) => {
		clearTimeout(timer.current);
		setStatus(s);
		timer.current = setTimeout(() => setStatus(null), s.error ? 8000 : s.undo ? 10000 : 3000);
	};
	return [status, show] as const;
}

type GameState = { status: 'loading' } | { status: 'found'; game: SgdbGame } | { status: 'pick'; reason?: string } | { status: 'error'; error: string };

function useSgdbGame(appid: number, hasKey: boolean) {
	const [state, setState] = useState<GameState>({ status: 'loading' });
	const [attempt, setAttempt] = useState(0);
	useEffect(() => {
		if (!hasKey) return undefined;
		let live = true;
		setState({ status: 'loading' });
		resolveGame(appid).then((r) => {
			if (!live) return;
			if (r.ok) setState({ status: 'found', game: r.game });
			else if (r.error === 'pick') setState({ status: 'pick', reason: t('game.notFound') });
			else setState({ status: 'error', error: r.error });
		});
		return () => {
			live = false;
		};
	}, [appid, hasKey, attempt]);
	return { state, setState, retry: () => setAttempt((n) => n + 1) };
}

/** An image that does not come from SteamGridDB (official artwork, a local file). */
function synthetic(id: number, url: string, author: string, style = 'custom'): SgdbImage {
	return { id, url, thumb: url, width: 0, height: 0, style, mime: '', nsfw: false, humor: false, score: 0, upvotes: 0, downvotes: 0, author };
}

const ORIGINAL_ID = -1;
const LOCAL_ID = -2;

/** Big Picture: the controller moves the focus, there is no mouse or file dialog. */
function useGamepad() {
	const [gamepad, setGamepad] = useState(false);
	useEffect(() => {
		let live = true;
		uiMode().then((m) => live && setGamepad(m === EUIMODE_GAMEPAD));
		return () => {
			live = false;
		};
	}, []);
	return gamepad;
}

/** In Big Picture the tabs are left out of the focus path: LB/RB switch them. */
const TOP_BUTTON: React.CSSProperties = { width: 'auto', minWidth: 0, padding: '4px 14px' };
const FOOTER_BUTTON: React.CSSProperties = { width: 'auto', minWidth: 0, paddingLeft: 18, paddingRight: 18 };

function Tabs({ active, onChange, gamepad, children }: { active: AssetKind; onChange: (k: AssetKind) => void; gamepad: boolean; children?: React.ReactNode }) {
	return (
		<Focusable flow-children="row" style={{ display: 'flex', alignItems: 'center', gap: 4, borderBottom: '1px solid rgba(255,255,255,0.1)', ...NO_DRAG }}>
			{ASSETS.map((a) => (
				<DialogButton
					key={a.kind}
					focusable={!gamepad}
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

function FilterBar({ kind, filters, onChange, onFile }: { kind: AssetKind; filters: Filters; onChange: (f: Filters) => void; onFile?: () => void }) {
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
			{canMove(kind) && (
				<>
					{label(t('filter.motion'))}
					<div style={{ minWidth: 150 }}>
						<Dropdown
							rgOptions={MOTIONS.map((m) => ({ data: m, label: t(`motion.${m}` as Key) }))}
							selectedOption={filters.motion}
							onChange={(o) => onChange({ ...filters, motion: o.data })}
						/>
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
			{onFile && (
				<>
					<div style={{ flex: 1 }} />
					<span style={{ color: '#8b929a', fontSize: 12 }}>{t('file.pasteHint')}</span>
					<DialogButton style={{ width: 'auto', minWidth: 0, padding: '4px 10px' }} title={t('file.choose')} onClick={onFile}>
						<FolderIcon />
					</DialogButton>
				</>
			)}
		</Focusable>
	);
}

export function ArtworkManager({ appid }: { appid: number }) {
	useLanguage();
	const settings = useSettings();
	const hasKey = !!settings?.hasKey;
	const { state: game, setState: setGame, retry } = useSgdbGame(appid, hasKey);
	const shortcut = isShortcut(appid);
	const gamepad = useGamepad();
	const [kind, setKind] = useState<AssetKind>('capsule');
	const defaults = useMemo(() => ({ ...DEFAULT_FILTERS, nsfw: !!settings?.nsfw, humor: !!settings?.humor, motion: settings?.motion ?? 'static' }), [settings?.nsfw, settings?.humor, settings?.motion]);
	const [filters, setFilters] = useState<Partial<Record<AssetKind, Filters>>>({});
	// The selection is kept per tab, so coming back to a tab keeps it.
	const [selection, setSelection] = useState<Partial<Record<AssetKind, SgdbImage | null>>>({});
	// undefined: nothing hovered; null: the "Current" card.
	const [hovered, setHovered] = useState<SgdbImage | null | undefined>(undefined);
	const [focusRequest, setFocusRequest] = useState(0);
	const [busy, setBusy] = useState(false);
	const [version, setVersion] = useState(0);
	const [picking, setPicking] = useState(false);
	const [showHistory, setShowHistory] = useState(false);
	const [showPreview, setShowPreview] = useState(() => localStorage.getItem(PREVIEW_KEY) !== '0');
	const [originals, setOriginals] = useState<Originals>({});
	const [local, setLocal] = useState<Partial<Record<AssetKind, SgdbImage>>>({});
	const [savedLogo, setSavedLogo] = useState<LogoPosition>(() => logoPosition(appid) ?? DEFAULT_LOGO_POSITION);
	const [logoDraft, setLogoDraft] = useState<LogoPosition>(savedLogo);
	const [status, showStatus] = useStatus();
	const root = useRef<HTMLDivElement>(null);
	const fileInput = useRef<HTMLInputElement>(null);

	const def = assetDef(kind);
	const f = filters[kind] ?? defaults;
	// Few games have animated images: resetting shows the still ones too, whatever the settings say.
	const cleared = canMove(kind) && defaults.motion === 'animated' ? { ...defaults, motion: 'all' as const } : defaults;
	const selected = selection[kind] ?? null;
	const gameId = game.status === 'found' ? game.game.id : 0;
	const found = game.status === 'found' && hasKey && !picking;
	const assetName = (k: AssetKind) => t(`asset.${k}` as Key);

	const currents = useMemo(() => {
		const out = {} as Record<AssetKind, { url: string | null; custom: boolean }>;
		for (const k of ALL_KINDS) {
			const type = assetDef(k).type;
			out[k] = type === 4 ? currentIcon(appid) : currentArtwork(appid, type, shortcut);
		}
		return out;
	}, [appid, shortcut, version]);
	const current = currents[kind];

	useEffect(() => setSelection({}), [gameId]);
	// Big Picture puts the focus on its search bar: move it into the grid once it is there.
	useEffect(() => {
		if (gamepad && found) setFocusRequest((n) => n + 1);
	}, [gamepad, found]);
	useEffect(() => setHovered(undefined), [kind]);

	useEffect(() => {
		let live = true;
		if (hasKey && (gameId || !shortcut)) findOriginals(appid, gameId || undefined).then((o) => live && setOriginals(o));
		return () => {
			live = false;
		};
	}, [appid, gameId, hasKey, shortcut]);

	const setSelected = (img: SgdbImage | null) => {
		setSelection((all) => ({ ...all, [kind]: img }));
		if (kind === 'logo' && img?.id === ORIGINAL_ID && originals.logo?.logoPosition) setLogoDraft(originals.logo.logoPosition);
	};

	// Official and local images come first in the grid.
	const extra: { image: SgdbImage; label: string }[] = [];
	const original = originals[kind];
	if (original) {
		const source = original.source === 'gog' ? 'GOG' : 'Steam';
		extra.push({ image: synthetic(ORIGINAL_ID, original.url, source, 'official'), label: t('grid.original', { source }) });
	}
	if (local[kind]) extra.push({ image: local[kind]!, label: t('grid.yourFile') });

	// --- Actions ------------------------------------------------------------------

	const run = async (work: () => Promise<Status | null>) => {
		setBusy(true);
		try {
			const s = await work();
			if (s) showStatus(s);
		} catch (e) {
			showStatus({ text: t('status.failed', { error: errorText(e instanceof Error ? e.message : String(e)) }), error: true });
		}
		// Steam updates its data a moment after the calls return.
		setTimeout(() => setVersion((v) => v + 1), 800);
		setBusy(false);
	};

	const apply = (img: SgdbImage) =>
		run(async () => {
			const logoPos = kind === 'logo' && img.id === ORIGINAL_ID ? originals.logo?.logoPosition : undefined;
			await applyImage(appid, kind, img.url, { logoPosition: logoPos });
			if (logoPos) setSavedLogo(logoPos);
			return { text: t('status.applied', { asset: assetName(kind) }), undo: true };
		});

	/** A click (A in Big Picture) on a card applies it: the preview already showed it. */
	const choose = (img: SgdbImage | null) => {
		if (busy) return;
		setSelected(img);
		if (img) apply(img);
	};

	const reset = () =>
		run(async () => {
			await resetImage(appid, kind);
			return { text: t('status.reset', { asset: assetName(kind) }), undo: true };
		});

	const undo = () =>
		run(async () => {
			const k = await undoLast(appid);
			return k ? { text: t('status.undone', { asset: assetName(k) }) } : { text: t('status.nothingToUndo'), info: true };
		});

	const undoOne = (e: HistoryEntry) =>
		run(async () => {
			const k = await undoEntry(e);
			return { text: t('status.undone', { asset: assetName(k) }) };
		});

	/** The same quick actions as in the game's context menu. */
	const quick = (key: 'toast.auto' | 'toast.filled' | 'toast.removed', work: () => Promise<AssetKind[]>) =>
		run(async () => {
			const done = await work();
			if (done.includes('logo')) setSavedLogo(logoPosition(appid) ?? officialLogoPosition(appid) ?? DEFAULT_LOGO_POSITION);
			return done.length ? { text: t(key, { list: done.map(assetName).join(', ') }), undo: true } : { text: t('toast.nothing'), info: true };
		});
	const auto = () => quick('toast.auto', () => autoArtwork(appid, gameId || undefined));
	const fill = () => quick('toast.filled', () => fillMissing(appid));
	const resetEverything = () => quick('toast.removed', () => resetAll(appid));

	const saveLogo = () =>
		run(async () => {
			await saveLogoPosition(appid, logoDraft);
			setSavedLogo(logoDraft);
			return { text: t('status.logoSaved') };
		});

	// --- Local files: the file dialog and Ctrl+V (Steam does not let files be dropped) ---

	const takeLocal = async (blob: Blob | null, url?: string) => {
		const src = blob ? await blobToDataUrl(blob) : url;
		if (!src) return;
		const img = synthetic(LOCAL_ID, src, t('grid.yourFile'));
		setLocal((all) => ({ ...all, [kind]: img }));
		choose(img);
	};

	useEffect(() => {
		const doc = root.current?.ownerDocument;
		if (!doc) return undefined;
		const typing = (e: Event) => !!(e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"]');
		const onPaste = (e: ClipboardEvent) => {
			if (typing(e) || !found) return;
			const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith('image/'));
			const text = e.clipboardData?.getData('text/plain')?.trim() ?? '';
			if (item) takeLocal(item.getAsFile());
			else if (/^https:\/\/\S+$/i.test(text)) takeLocal(null, text);
			else return;
			e.preventDefault();
		};
		const onKey = (e: KeyboardEvent) => {
			if (typing(e) || !found) return;
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
				e.preventDefault();
				if (!busy) undo();
			} else if (!e.ctrlKey && !e.altKey && !e.metaKey && /^[1-5]$/.test(e.key)) {
				setKind(ASSETS[Number(e.key) - 1].kind);
			}
		};
		doc.addEventListener('paste', onPaste);
		doc.addEventListener('keydown', onKey);
		return () => {
			doc.removeEventListener('paste', onPaste);
			doc.removeEventListener('keydown', onKey);
		};
	});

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

	const pick = (g: SgdbGame) => {
		saveGame(appid, g);
		setGame({ status: 'found', game: g });
		setPicking(false);
	};

	const togglePreview = () => {
		localStorage.setItem(PREVIEW_KEY, showPreview ? '0' : '1');
		setShowPreview(!showPreview);
	};

	// --- Preview ------------------------------------------------------------------

	const previewImages: PreviewImages = {};
	for (const k of ALL_KINDS) previewImages[k] = currents[k].url;
	const shown = hovered;
	if (shown) previewImages[kind] = shown.url.startsWith('data:') ? shown.url : shown.thumb || shown.url;

	// --- Layout -------------------------------------------------------------------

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
	else if (showHistory)
		body = (
			<div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
				<HistoryPanel appid={appid} version={version} busy={busy} onUndo={undoOne} />
			</div>
		);
	else
		body = (
			<>
				<FilterBar kind={kind} filters={f} onChange={(nf) => setFilters((all) => ({ ...all, [kind]: nf }))} onFile={gamepad ? undefined : () => fileInput.current?.click()} />
				{kind === 'icon' && <div style={{ color: '#8b929a', fontSize: 12, paddingBottom: 8 }}>{t(shortcut ? 'icon.noteShortcut' : 'icon.noteGame')}</div>}
				{kind === 'logo' && (
					<LogoEditor
						value={logoDraft}
						onChange={setLogoDraft}
						official={originals.logo?.logoPosition ?? officialLogoPosition(appid)}
						onSave={saveLogo}
						saved={JSON.stringify(logoDraft) === JSON.stringify(savedLogo)}
						busy={busy}
					/>
				)}
				<div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
					<ImageGrid
						def={def}
						gameId={gameId}
						filters={f}
						current={current}
						extra={extra}
						selected={selected}
						onSelect={choose}
						onHover={setHovered}
						focusRequest={focusRequest}
						onResetFilters={JSON.stringify(f) === JSON.stringify(cleared) ? undefined : () => setFilters((all) => ({ ...all, [kind]: cleared }))}
					/>
				</div>
			</>
		);

	// Details of the image under the mouse or focus, else of the one applied last.
	const about = hovered ?? selected;
	const details = about
		? [
				about.width ? `${about.width}×${about.height}` : '',
				t(`style.${about.style}` as Key) || about.style,
				isVideo(about.thumb) ? t('footer.animated') : '',
				about.author ? t('footer.author', { author: about.author }) : '',
				about.upvotes || about.downvotes ? `▲${about.upvotes} ▼${about.downvotes}` : '',
			]
				.filter(Boolean)
				.join(' · ')
		: t('footer.nothing');

	return (
		<Focusable
			ref={root}
			flow-children="column"
			onButtonDown={onButtonDown}
			actionDescriptionMap={found ? ({ [BUMPER_LEFT]: t('tabs.prev'), [BUMPER_RIGHT]: t('tabs.next') } as any) : undefined}
			style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: 4 }}
		>
			<input
				ref={fileInput}
				type="file"
				accept="image/png,image/jpeg,image/webp,image/gif,image/x-icon,.ico"
				style={{ display: 'none' }}
				onChange={(e) => {
					const file = e.currentTarget.files?.[0];
					e.currentTarget.value = '';
					if (file) takeLocal(file);
				}}
			/>
			<div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
				<div style={{ flex: 1, fontSize: 22, fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{appName(appid)}</div>
				{found && (
					<Focusable flow-children="row" style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none', ...ABOVE_TITLE_BAR }}>
						<DialogButton style={TOP_BUTTON} disabled={busy} onClick={auto}>
							{t('menu.auto')}
						</DialogButton>
						<DialogButton style={TOP_BUTTON} disabled={busy} onClick={fill}>
							{t('menu.fill')}
						</DialogButton>
						<DialogButton style={TOP_BUTTON} disabled={busy} onClick={resetEverything}>
							{t('menu.resetAll')}
						</DialogButton>
						<DialogButton
							style={{ ...TOP_BUTTON, marginLeft: 8, padding: '4px 10px', display: 'flex', alignItems: 'center', opacity: showPreview ? 1 : 0.6 }}
							title={showPreview ? t('action.hidePreview') : t('action.showPreview')}
							onClick={togglePreview}
						>
							<EyeIcon off={!showPreview} />
						</DialogButton>
					</Focusable>
				)}
			</div>
			{found && showPreview && (
				<Preview
					images={previewImages}
					logoPosition={logoDraft}
					name={appName(appid)}
					active={kind}
					onPick={
						gamepad
							? undefined
							: (k) => {
									setKind(k);
									setShowHistory(false);
								}
					}
				/>
			)}
			{found && (
				<Tabs
					active={kind}
					gamepad={gamepad}
					onChange={(k) => {
						setKind(k);
						setShowHistory(false);
					}}
				>
					<span style={{ color: '#8b929a', fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
						{t('window.game')}: <span style={{ color: '#dfe3e6' }}>{game.game.name}</span>
					</span>
					<DialogButton style={{ width: 'auto', minWidth: 0, padding: '4px 14px', marginLeft: 8, marginBottom: 4 }} onClick={() => setPicking(true)}>
						<WithIcon icon={<SwapIcon />}>{t('window.changeGame')}</WithIcon>
					</DialogButton>
				</Tabs>
			)}
			{body}
			{found && (
				<Focusable flow-children="row" style={{ display: 'flex', alignItems: 'center', gap: 12, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
					<div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: !status ? '#8b929a' : status.error ? '#ff7b7b' : status.info ? '#ff7b7b' : '#8fd18f' }}>
						<span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{status ? status.text : busy ? t('footer.applying') : details}</span>
						{status?.undo && (
							<DialogButton style={{ width: 'auto', minWidth: 0, padding: '2px 12px' }} disabled={busy} onClick={undo}>
								<WithIcon icon={<UndoIcon />}>{t('history.undo')}</WithIcon>
							</DialogButton>
						)}
					</div>
					<DialogButton style={FOOTER_BUTTON} onClick={() => setShowHistory(!showHistory)}>
						{showHistory ? <WithIcon icon={<BackIcon />}>{t('history.close')}</WithIcon> : <WithIcon icon={<HistoryIcon />}>{t('history.open')}</WithIcon>}
					</DialogButton>
					<DialogButton style={FOOTER_BUTTON} disabled={busy || !current.custom || showHistory} onClick={reset}>
						{t('footer.reset')}
					</DialogButton>
				</Focusable>
			)}
		</Focusable>
	);
}
