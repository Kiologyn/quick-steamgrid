import { DialogButton, Dropdown, Focusable, ModalRoot, Router, Tabs, TextField, ToggleField, showModal } from 'millennium';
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
			<TextField label="Поиск игры" value={text} onChange={(e) => setText(e.currentTarget.value)} />
			<DialogButton onClick={() => record('window_button', { text })}>Кнопка Steam</DialogButton>
		</div>
	);
}

function FilePick() {
	const [info, setInfo] = useState('Файл не выбран');
	const [hover, setHover] = useState(false);
	const take = async (file: File | undefined, how: string) => {
		if (!file) return record('window_file', { how, file: null });
		const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
		const value = { how, name: file.name, size: file.size, type: file.type, head: Array.from(head) };
		setInfo(`${file.name} · ${file.size} байт`);
		record('window_file', value);
	};
	return (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '8px 2px' }}>
			<input type="file" accept="image/png,image/jpeg,image/webp,image/x-icon" onChange={(e) => take(e.currentTarget.files?.[0], 'input')} />
			<div
				onDragOver={(e) => (e.preventDefault(), setHover(true))}
				onDragLeave={() => setHover(false)}
				onDrop={(e) => (e.preventDefault(), setHover(false), take(e.dataTransfer.files?.[0], 'drop'))}
				style={{ height: 160, border: `2px dashed ${hover ? '#4cb3ff' : '#4a5568'}`, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
			>
				Перетащите картинку сюда
			</div>
			<div>{info}</div>
		</div>
	);
}

function Content({ appid }: { appid: number }) {
	const ref = useRef<HTMLDivElement>(null);
	const [tab, setTab] = useState('grid');
	useEffect(() => {
		const doc = ref.current?.ownerDocument;
		const win = doc?.defaultView;
		record('window_opened', { appid, name: overview(appid)?.display_name, separateWindow: doc !== document, width: win?.innerWidth, height: win?.innerHeight });
		const onResize = () => record('window_resized', { width: win?.innerWidth, height: win?.innerHeight });
		win?.addEventListener('resize', onResize);
		return () => win?.removeEventListener('resize', onResize);
	}, []);
	return (
		<div ref={ref} style={{ minHeight: 560, display: 'flex', flexDirection: 'column' }}>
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
			{TABS.find((t) => t.id === tab)?.render()}
		</div>
	);
}

const TABS = [
	{ id: 'grid', title: 'Сетка', render: () => <Grid /> },
	{ id: 'controls', title: 'Элементы Steam', render: () => <Controls /> },
	{ id: 'file', title: 'Файл', render: () => <FilePick /> },
	{ id: 'steam-tabs', title: 'Вкладки Steam', render: () => <SteamTabsProbe /> },
];

/** Steam's own Tabs, isolated: the first run showed only a spinner with them. */
function SteamTabsProbe() {
	const [tab, setTab] = useState('a');
	return (
		<div style={{ height: 300 }}>
			<Tabs
				activeTab={tab}
				onShowTab={setTab}
				tabs={[
					{ id: 'a', title: 'Первая', content: <div style={{ padding: 16 }}>Содержимое первой вкладки</div> },
					{ id: 'b', title: 'Вторая', content: <div style={{ padding: 16 }}>Содержимое второй вкладки</div> },
				]}
			/>
		</div>
	);
}

function TestModal({ appid, closeModal }: { appid: number; closeModal?: () => void }) {
	return (
		<ModalRoot closeModal={closeModal} bAllowFullSize>
			<Content appid={appid} />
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
