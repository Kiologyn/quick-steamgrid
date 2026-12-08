import { DialogButton, Dropdown, Field, TextField } from 'millennium';
import { useEffect, useState } from 'react';
import { callJson, record, step, useReport } from './report';
import { clearIconOverride, iconCallCounts, overrideIcon, restoreShortcutIcon, setTestShortcutIcon, testIconDataUrl } from './icons';
import { openTestWindow } from './TestWindow';
import { accountId } from './steam';

// Plugin page in Millennium settings: buttons for the checks that change something
// visible, plus a live summary of the report.

const SGDB_FULL_PNG = 'https://cdn2.steamgriddb.com/grid/7668636048c4fbe8df8ffb388679e933.png';

async function bridgeTest() {
	const out: Record<string, unknown> = {};
	for (const mb of [1, 5, 10, 20]) {
		const payload = 'QUJD'.repeat((mb * 1024 * 1024) / 4);
		let t = performance.now();
		try {
			const r = await callJson(backend.spike_echo_len(payload));
			out[`to_lua_${mb}mb`] = { ok: r.len === payload.length, len: r.len, ms: Math.round(performance.now() - t) };
		} catch (e) {
			out[`to_lua_${mb}mb`] = { ok: false, error: String(e) };
		}
		t = performance.now();
		try {
			const s = await backend.spike_make_payload(mb);
			out[`from_lua_${mb}mb`] = { ok: s.length === mb * 1024 * 1024, len: s.length, ms: Math.round(performance.now() - t) };
		} catch (e) {
			out[`from_lua_${mb}mb`] = { ok: false, error: String(e) };
		}
	}
	return out;
}

async function downloadTest() {
	const r = await callJson(backend.spike_download(SGDB_FULL_PNG));
	if (r.error || !r.ok) return r;
	const bin = atob(r.b64.slice(0, 12));
	const { b64, ...rest } = r;
	return { ...rest, png_signature_ok: bin.slice(1, 4) === 'PNG', b64_received: b64.length };
}

function Summary() {
	const report = useReport();
	const keys = Object.keys(report).filter((k) => k !== 'started');
	return (
		<div style={{ fontFamily: 'monospace', fontSize: 12, lineHeight: 1.5, maxHeight: 220, overflowY: 'auto', whiteSpace: 'pre-wrap' }}>
			{keys.map((k) => {
				const v: any = (report[k] as any)?.value;
				const bad = v && typeof v === 'object' && 'error' in v;
				return (
					<div key={k} style={{ color: bad ? '#ff8f8f' : undefined }}>
						{bad ? '✗' : '✓'} {k}
						{bad ? `: ${v.error}` : ''}
					</div>
				);
			})}
		</div>
	);
}

export function SpikePanel() {
	const [appid, setAppid] = useState('620');
	const [shortcuts, setShortcuts] = useState<{ appid: number; name: string; icon: string }[]>([]);
	const [shortcut, setShortcut] = useState<number | null>(null);
	const [busy, setBusy] = useState('');
	const [path, setPath] = useState('');

	useEffect(() => {
		callJson(backend.spike_shortcuts(accountId()))
			.then((r) => {
				setShortcuts(r.list ?? []);
				record('shortcuts', { exists: r.exists, count: r.list?.length ?? 0, error: r.error });
			})
			.catch((e) => record('shortcuts', { error: String(e) }));
		callJson(backend.spike_ping('path'))
			.then((r) => setPath(`${r.data_dir}/spike-report.json`))
			.catch(() => undefined);
	}, []);

	const run = async (key: string, fn: () => unknown) => {
		setBusy(key);
		await step(key, fn);
		setBusy('');
	};
	const id = Number(appid);
	const sc = shortcuts.find((s) => s.appid === shortcut);

	return (
		<>
			<Field label="Отчёт проверок" description={path ? `Сохраняется в ${path}` : undefined} />
			<Summary />
			<Field label="Мост Lua ↔ интерфейс: 1, 5, 10, 20 МБ" description="Интерфейс Steam может подвиснуть на пару секунд.">
				<DialogButton disabled={!!busy} onClick={() => run('bridge', bridgeTest)}>
					{busy === 'bridge' ? 'Идёт…' : 'Запустить'}
				</DialogButton>
			</Field>
			<Field label="Скачать картинку SteamGridDB через бэкенд">
				<DialogButton disabled={!!busy} onClick={() => run('download', downloadTest)}>
					{busy === 'download' ? 'Идёт…' : 'Запустить'}
				</DialogButton>
			</Field>
			<Field label="AppID Steam-игры для проверки иконки" description="620 — Portal 2. Подойдёт любая игра из вашей библиотеки.">
				<TextField value={appid} onChange={(e) => setAppid(e.currentTarget.value)} />
			</Field>
			<Field label="Подменить иконку (розовая «Q»)" description="Сначала без перерисовки, потом с ней. Посмотрите список библиотеки, страницу игры, «Недавние».">
				<div style={{ display: 'flex', gap: 8 }}>
					<DialogButton onClick={() => overrideIcon(id, testIconDataUrl(64), false)}>Без перерисовки</DialogButton>
					<DialogButton onClick={() => overrideIcon(id, testIconDataUrl(64), true)}>С перерисовкой</DialogButton>
					<DialogButton onClick={() => (clearIconOverride(id), record('icon_calls', iconCallCounts()))}>Вернуть</DialogButton>
				</div>
			</Field>
			<Field label="Иконка ярлыка не из Steam (.ico)" description={sc ? `Сейчас: ${sc.icon || 'иконка exe'}` : 'Выберите ярлык'}>
				<div style={{ display: 'flex', gap: 8 }}>
					<Dropdown
						rgOptions={shortcuts.map((s) => ({ data: s.appid, label: s.name }))}
						selectedOption={shortcut}
						strDefaultLabel="Ярлык…"
						onChange={(o) => setShortcut(o.data)}
					/>
					<DialogButton disabled={!sc} onClick={() => sc && run(`shortcut_${sc.appid}`, () => setTestShortcutIcon(sc.appid))}>
						Поставить .ico
					</DialogButton>
					<DialogButton disabled={!sc} onClick={() => sc && restoreShortcutIcon(sc.appid, sc.icon)}>
						Вернуть
					</DialogButton>
				</div>
			</Field>
			<Field label="Тестовое окно" description="То же окно открывается из меню игры: «Quick SteamGrid: тест».">
				<DialogButton onClick={() => openTestWindow(id || 620)}>Открыть</DialogButton>
			</Field>
		</>
	);
}
