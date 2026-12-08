import { DialogButton, Dropdown, Focusable, ModalRoot, Router, TextField, ToggleField, showModal } from 'millennium';
import { useEffect, useRef, useState } from 'react';
import { errorInfo, record } from './report';
import { EUIMODE_GAMEPAD, overview, uiMode } from './steam';

// Test window: Steam components next to our own grid, file picking and drag & drop.

const SAMPLE_APPS = [620, 400, 570, 730, 440, 292030, 413150, 367520, 1091500, 105600];
const capsule = (id: number) => `https://shared.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`;

function Grid() {
	const [picked, setPicked] = useState<number | null>(null);
	const pick = (id: number, how: string) => {
		setPicked(id);
		record('window_grid_pick', { id, how });
	};
	return (
		<Focusable flow-children="row" style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 12, padding: '8px 2px' }}>
			{SAMPLE_APPS.map((id) => (
				<Focusable
					key={id}
					onActivate={() => pick(id, 'activate')}
					onClick={() => pick(id, 'click')}
					style={{ borderRadius: 4, outline: picked === id ? '3px solid #4cb3ff' : 'none', outlineOffset: 2, cursor: 'pointer' }}
				>
					<img src={capsule(id)} loading="lazy" style={{ width: '100%', aspectRatio: '2 / 3', objectFit: 'cover', display: 'block', borderRadius: 4 }} />
				</Focusable>
			))}
		</Focusable>
	);
}

function Controls() {
	const [on, setOn] = useState(true);
	const [opt, setOpt] = useState('alternate');
	const [text, setText] = useState('');
	return (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '8px 2px' }}>
			<ToggleField label="Переключатель Steam" checked={on} onChange={(v) => (setOn(v), record('window_toggle', { v }))} />
			<Dropdown
				rgOptions={[
					{ data: 'alternate', label: 'Альтернативные' },
					{ data: 'no_logo', label: 'Без логотипа' },
					{ data: 'material', label: 'Material' },
				]}
				selectedOption={opt}
				onChange={(o) => (setOpt(o.data), record('window_dropdown', { v: o.data }))}
			/>
			<TextField label="Поиск игры" description="Введите что-нибудь — видно ли поле и текст?" bShowClearAction value={text} onChange={(e) => setText(e.currentTarget.value)} onBlur={() => record('window_text', { text })} />
			<DialogButton onClick={() => record('window_button', { text })}>Кнопка Steam</DialogButton>
		</div>
	);
}

function FilePick() {
	const ref = useRef<HTMLDivElement>(null);
	const [info, setInfo] = useState('Файл не выбран');
	const [hover, setHover] = useState(false);
	const take = async (file: File | undefined, how: string) => {
		if (!file) return record(`window_file_${how}`, { file: null });
		const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
		setInfo(`${how}: ${file.name || '(без имени)'} · ${file.size} байт`);
		record(`window_file_${how}`, { name: file.name, size: file.size, type: file.type, head: Array.from(head) });
	};
	// Listeners on the whole popup document: shows whether drag events reach the page at all,
	// and Ctrl+V with an image as the fallback when the window refuses file drops.
	useEffect(() => {
		const doc = ref.current?.ownerDocument;
		if (!doc) return undefined;
		const seen: Record<string, unknown> = {};
		const onDrag = (e: DragEvent) => {
			e.preventDefault();
			if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
			if (!seen[e.type]) {
				seen[e.type] = { types: Array.from(e.dataTransfer?.types ?? []), effectAllowed: e.dataTransfer?.effectAllowed, files: e.dataTransfer?.files.length ?? 0 };
				record('window_drag_events', { ...seen });
			}
			if (e.type === 'drop') take(e.dataTransfer?.files?.[0], 'drop');
		};
		const onPaste = (e: ClipboardEvent) => {
			const items = Array.from(e.clipboardData?.items ?? []);
			record('window_paste', { types: items.map((i) => `${i.kind}:${i.type}`) });
			const img = items.find((i) => i.kind === 'file');
			if (img) take(img.getAsFile() ?? undefined, 'paste');
		};
		const types = ['dragenter', 'dragover', 'drop'] as const;
		types.forEach((t) => doc.addEventListener(t, onDrag));
		doc.addEventListener('paste', onPaste);
		return () => {
			types.forEach((t) => doc.removeEventListener(t, onDrag));
			doc.removeEventListener('paste', onPaste);
		};
	}, []);
	return (
		<div ref={ref} style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '8px 2px' }}>
			<input type="file" accept="image/png,image/jpeg,image/webp,image/x-icon" onChange={(e) => take(e.currentTarget.files?.[0], 'input')} />
			<div
				onDragEnter={() => setHover(true)}
				onDragLeave={() => setHover(false)}
				onDrop={() => setHover(false)}
				style={{ height: 160, border: `2px dashed ${hover ? '#4cb3ff' : '#4a5568'}`, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}
			>
				Перетащите картинку сюда
				<br />
				или скопируйте картинку и нажмите Ctrl+V
			</div>
			<div>{info}</div>
		</div>
	);
}

/** The modal's ancestors with their boxes: shows what keeps it smaller than the window. */
function layoutChain(el: HTMLElement | null) {
	const out = [];
	for (let p = el?.parentElement; p && p.tagName !== 'HTML'; p = p.parentElement) {
		const r = p.getBoundingClientRect();
		const cs = p.ownerDocument.defaultView!.getComputedStyle(p);
		out.push({
			tag: p.tagName.toLowerCase(),
			cls: String(p.className).slice(0, 70),
			box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
			css: [cs.position, cs.display, `max ${cs.maxWidth}/${cs.maxHeight}`, `m ${cs.margin}`, `p ${cs.padding}`, `ovf ${cs.overflowY}`].join(' · '),
		});
	}
	return out;
}

/** Stretches every ancestor up to <body> over the whole popup window. */
function stretchAncestors(el: HTMLElement | null) {
	for (let p = el?.parentElement; p && p.tagName !== 'HTML'; p = p.parentElement) {
		Object.assign(p.style, { width: '100%', height: '100%', maxWidth: 'none', maxHeight: 'none', margin: '0', boxSizing: 'border-box' });
	}
}

function Content({ appid, popout = false }: { appid: number; popout?: boolean }) {
	const ref = useRef<HTMLDivElement>(null);
	const [tab, setTab] = useState('grid');
	useEffect(() => {
		const doc = ref.current?.ownerDocument;
		const win = doc?.defaultView;
		const separateWindow = doc !== document;
		record('window_opened', { appid, name: overview(appid)?.display_name, separateWindow, width: win?.innerWidth, height: win?.innerHeight });
		if (popout) {
			record('window_layout_before', layoutChain(ref.current));
			stretchAncestors(ref.current);
			requestAnimationFrame(() => record('window_layout_after', layoutChain(ref.current)));
		}
		const onResize = () => record('window_resized', { width: win?.innerWidth, height: win?.innerHeight });
		win?.addEventListener('resize', onResize);
		return () => win?.removeEventListener('resize', onResize);
	}, []);
	return (
		// In the popout its ancestors are stretched to the window (stretchAncestors); in Big Picture it is a page.
		<div ref={ref} style={{ width: '100%', height: '100%', minHeight: 560, display: 'flex', flexDirection: 'column' }}>
			<div style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Quick SteamGrid — тест · {overview(appid)?.display_name ?? appid}</div>
			{/* Own tab bar: Steam's Tabs only showed a spinner in the popout window. */}
			<Focusable flow-children="row" style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
				{TABS.map((t) => (
					<DialogButton
						key={t.id}
						onClick={() => (setTab(t.id), record('window_tab', { t: t.id }))}
						style={{ width: 'auto', minWidth: 0, padding: '0 16px', opacity: tab === t.id ? 1 : 0.6 }}
					>
						{t.title}
					</DialogButton>
				))}
			</Focusable>
			<div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>{TABS.find((t) => t.id === tab)?.render()}</div>
		</div>
	);
}

const TABS = [
	{ id: 'grid', title: 'Сетка', render: () => <Grid /> },
	{ id: 'controls', title: 'Элементы Steam', render: () => <Controls /> },
	{ id: 'file', title: 'Файл', render: () => <FilePick /> },
];

function TestModal({ appid, closeModal }: { appid: number; closeModal?: () => void }) {
	return (
		<ModalRoot closeModal={closeModal} bAllowFullSize>
			<Content appid={appid} popout />
		</ModalRoot>
	);
}

export const TEST_ROUTE = '/quick-steamgrid/test';

// Millennium has no useParams, so the Big Picture page takes its appid from here.
let pageAppid = 0;

/** Big Picture page at TEST_ROUTE. */
export function TestPage() {
	const appid = pageAppid;
	return (
		<div style={{ padding: '60px 24px 24px' }}>
			<Content appid={appid} />
		</div>
	);
}

export async function openTestWindow(appid: number) {
	const mode = await uiMode();
	record('window_request', { appid, mode });
	if (mode === EUIMODE_GAMEPAD) {
		pageAppid = appid;
		Router.Navigate(TEST_ROUTE);
		return;
	}
	// Without a parent Millennium looks the window up through findSP(), which
	// fails on the current Steam (no "root_1_" nav tree), so pass it explicitly.
	const { win, from } = parentWindow();
	const fail = (e: unknown) => record('window_show_modal', { parent: from, ...errorInfo(e) });
	try {
		// Steam's showModal is async: its errors arrive as a rejected promise.
		const res: any = showModal(<TestModal appid={appid} />, win, {
			strTitle: 'Quick SteamGrid — тест',
			bForcePopOut: true,
			popupWidth: 1000,
			popupHeight: 720,
			bHideMainWindowForPopouts: false,
		});
		if (typeof res?.then === 'function') res.then(() => record('window_show_modal', { parent: from, ok: true }), fail);
		else record('window_show_modal', { parent: from, ok: true });
	} catch (e) {
		fail(e);
	}
}

/** The window Steam itself passes to showModal: the active Steam window, else the main one. */
function parentWindow(): { win: Window; from: string } {
	const w = window as any;
	const active = w.SteamUIStore?.ActiveWindowInstance?.BrowserWindow;
	if (active) return { win: active, from: 'ActiveWindowInstance' };
	const main = w.g_PopupManager?.GetExistingPopup?.('SP Desktop_uid0')?.m_popup?.window;
	if (main) return { win: main, from: 'SP Desktop_uid0' };
	return { win: window, from: 'shared context window' };
}
