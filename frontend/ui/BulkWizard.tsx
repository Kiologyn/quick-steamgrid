import { DialogButton, Dropdown, Focusable, SteamSpinner, Toggle } from 'millennium';
import { useMemo, useRef, useState } from 'react';
import { newRunId, undoRun } from '../core/actions';
import { ASSETS, type AssetKind } from '../core/assets';
import { applyBulk, pickCount, planBulk, type BulkControl, type BulkMode, type BulkRow, type BulkSource } from '../core/bulk';
import { useSettings } from '../core/settings';
import { t, useLanguage, type Key } from '../i18n';
import { appName } from '../steam/app';
import { libraryGames, userCollections, type LibraryApp } from '../steam/library';
import { ACCENT, RemoteImage } from './common';

const SOURCE_ORDERS: BulkSource[][] = [['original', 'sgdb'], ['sgdb', 'original'], ['original'], ['sgdb']];

type Phase =
	| { name: 'setup' }
	| { name: 'finding'; done: number; total: number }
	| { name: 'review' }
	| { name: 'applying'; done: number; total: number }
	| { name: 'done'; ok: number; failed: number }
	| { name: 'undoing'; done: number; total: number }
	| { name: 'undone'; n: number };

const box: React.CSSProperties = { background: 'rgba(255,255,255,0.04)', borderRadius: 3, padding: '10px 12px' };
const label: React.CSSProperties = { color: '#8b929a', fontSize: 12, marginBottom: 6 };

function Bar({ done, total }: { done: number; total: number }) {
	const pct = total ? Math.round((done / total) * 100) : 0;
	return (
		<div style={{ height: 6, background: 'rgba(255,255,255,0.08)', borderRadius: 3, overflow: 'hidden', margin: '12px 0' }}>
			<div style={{ width: `${pct}%`, height: '100%', background: ACCENT, transition: 'width 0.2s' }} />
		</div>
	);
}

/** Fills in or replaces artwork for many games at once, as one run that can be undone. */
export function BulkWizard({ appid }: { appid?: number }) {
	useLanguage();
	const settings = useSettings();
	const hasKey = !!settings?.hasKey;
	const collections = useMemo(userCollections, []);

	const [scope, setScope] = useState(appid ? 'one' : 'all');
	const [kinds, setKinds] = useState<AssetKind[]>(ASSETS.map((a) => a.kind));
	const [mode, setMode] = useState<BulkMode>('missing');
	const [order, setOrder] = useState(0);
	const [phase, setPhase] = useState<Phase>({ name: 'setup' });
	const [rows, setRows] = useState<BulkRow[]>([]);
	const [paused, setPaused] = useState(false);
	const control = useRef<BulkControl>({ paused: false, stopped: false });
	const run = useRef('');

	const orders = SOURCE_ORDERS.filter((o) => hasKey || !o.includes('sgdb'));
	const sources = orders[Math.min(order, orders.length - 1)] ?? ['original'];

	const scopeApps = (): LibraryApp[] => {
		if (scope === 'one' && appid) return [{ appid, name: appName(appid), shortcut: libraryGames().find((g) => g.appid === appid)?.shortcut ?? false }];
		if (scope.startsWith('c:')) return collections.find((c) => c.id === scope.slice(2))?.apps() ?? [];
		const all = libraryGames();
		if (scope === 'shortcuts') return all.filter((g) => g.shortcut);
		if (scope === 'steam') return all.filter((g) => !g.shortcut);
		return all;
	};

	const skip = settings?.skip ?? {};
	const inScope = scopeApps();
	const apps = scope === 'one' ? inScope : inScope.filter((a) => !skip[String(a.appid)]);
	const skipped = inScope.length - apps.length;

	const find = async () => {
		setPhase({ name: 'finding', done: 0, total: 0 });
		const found = await planBulk(apps, { kinds, mode, sources, nsfw: !!settings?.nsfw, humor: !!settings?.humor, motion: settings?.motion ?? 'static', hasKey }, (done, total) =>
			setPhase({ name: 'finding', done, total }),
		);
		setRows(found);
		setPhase({ name: 'review' });
	};

	const apply = async () => {
		control.current = { paused: false, stopped: false };
		setPaused(false);
		run.current = newRunId();
		const total = pickCount(rows);
		setPhase({ name: 'applying', done: 0, total });
		const r = await applyBulk(rows, run.current, control.current, (done) => setPhase({ name: 'applying', done, total }));
		setRows([...rows]);
		setPhase({ name: 'done', ok: r.ok, failed: r.failed });
	};

	const undoAll = async () => {
		setPhase({ name: 'undoing', done: 0, total: 0 });
		const n = await undoRun(run.current, (done, total) => setPhase({ name: 'undoing', done, total }));
		setPhase({ name: 'undone', n });
	};

	const toggleRow = (i: number) => setRows(rows.map((r, j) => (j === i ? { ...r, enabled: !r.enabled } : r)));
	const setAll = (on: boolean) => setRows(rows.map((r) => ({ ...r, enabled: on && Object.keys(r.picks).length > 0 })));

	const scopeOptions = [
		...(appid ? [{ data: 'one', label: t('bulk.scope.one', { name: appName(appid) }) }] : []),
		{ data: 'all', label: t('bulk.scope.all') },
		{ data: 'steam', label: t('bulk.scope.steam') },
		{ data: 'shortcuts', label: t('bulk.scope.shortcuts') },
		...collections.map((c) => ({ data: `c:${c.id}`, label: t('bulk.scope.collection', { name: c.name }) })),
	];
	const sourceName = (s: BulkSource) => t(`bulk.source.${s}` as Key);

	let body: React.ReactNode;
	if (!settings) body = <SteamSpinner />;
	else if (phase.name === 'setup') {
		body = (
			<Focusable flow-children="column" style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 640 }}>
				<div style={box}>
					<div style={label}>{t('bulk.scope')}</div>
					<Dropdown rgOptions={scopeOptions} selectedOption={scope} onChange={(o) => setScope(o.data)} />
					<div style={{ ...label, marginTop: 6, marginBottom: 0 }}>
						{apps.length ? `${apps.length}` : t('bulk.noGames')}
						{skipped > 0 && ` · ${t('bulk.skipped', { n: skipped })}`}
					</div>
				</div>
				<div style={box}>
					<div style={label}>{t('bulk.types')}</div>
					<Focusable flow-children="row" style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
						{ASSETS.map((a) => (
							<label key={a.kind} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
								<Toggle value={kinds.includes(a.kind)} onChange={(on) => setKinds(on ? [...kinds, a.kind] : kinds.filter((k) => k !== a.kind))} />
								{t(`asset.${a.kind}` as Key)}
							</label>
						))}
					</Focusable>
				</div>
				<div style={box}>
					<div style={label}>{t('bulk.mode')}</div>
					<Dropdown
						rgOptions={(['missing', 'replace', 'all'] as BulkMode[]).map((m) => ({ data: m, label: t(`bulk.mode.${m}` as Key) }))}
						selectedOption={mode}
						onChange={(o) => setMode(o.data)}
					/>
					<div style={{ ...label, marginTop: 6, marginBottom: 0 }}>{t('bulk.modeHint')}</div>
				</div>
				<div style={box}>
					<div style={label}>{t('bulk.sources')}</div>
					<Dropdown
						rgOptions={orders.map((o, i) => ({ data: i, label: o.map(sourceName).join(' → ') }))}
						selectedOption={Math.min(order, orders.length - 1)}
						onChange={(o) => setOrder(o.data)}
					/>
					{!hasKey && <div style={{ ...label, marginTop: 6, marginBottom: 0 }}>{t('error.no_key')}</div>}
				</div>
				<DialogButton style={{ width: 'auto', alignSelf: 'flex-start', minWidth: 200 }} disabled={!apps.length || !kinds.length} onClick={find}>
					{t('bulk.find')}
				</DialogButton>
			</Focusable>
		);
	} else if (phase.name === 'finding') {
		body = (
			<div style={{ maxWidth: 640 }}>
				<div>{t('bulk.finding', { done: phase.done, total: phase.total || '…' })}</div>
				<Bar done={phase.done} total={phase.total} />
				<SteamSpinner />
			</div>
		);
	} else if (phase.name === 'review') {
		const n = pickCount(rows);
		const games = rows.filter((r) => r.enabled).length;
		body = (
			<div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0, flex: 1 }}>
				<Focusable flow-children="row" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
					<span style={{ flex: 1 }}>{n ? t('bulk.found', { games, images: n }) : t('bulk.noneFound')}</span>
					<DialogButton style={{ width: 'auto' }} onClick={() => setAll(true)}>
						{t('bulk.all')}
					</DialogButton>
					<DialogButton style={{ width: 'auto' }} onClick={() => setAll(false)}>
						{t('bulk.none')}
					</DialogButton>
					<DialogButton style={{ width: 'auto' }} onClick={() => setPhase({ name: 'setup' })}>
						{t('bulk.back')}
					</DialogButton>
					<DialogButton style={{ width: 'auto', minWidth: 160 }} disabled={!n} onClick={apply}>
						{t('bulk.apply', { n })}
					</DialogButton>
				</Focusable>
				<Focusable flow-children="column" style={{ display: 'flex', flexDirection: 'column', gap: 2, overflowY: 'auto', minHeight: 0, flex: 1 }}>
					{rows.map((r, i) => (
						<RowView key={r.appid} row={r} onToggle={() => toggleRow(i)} />
					))}
				</Focusable>
			</div>
		);
	} else if (phase.name === 'applying' || phase.name === 'undoing') {
		body = (
			<Focusable flow-children="column" style={{ maxWidth: 640 }}>
				<div>{t(phase.name === 'applying' ? 'bulk.applying' : 'bulk.undoing', { done: phase.done, total: phase.total || '…' })}</div>
				<Bar done={phase.done} total={phase.total} />
				{phase.name === 'applying' && (
					<Focusable flow-children="row" style={{ display: 'flex', gap: 8 }}>
						<DialogButton
							style={{ width: 'auto', minWidth: 140 }}
							onClick={() => {
								control.current.paused = !control.current.paused;
								setPaused(control.current.paused);
							}}
						>
							{paused ? t('bulk.resume') : t('bulk.pause')}
						</DialogButton>
						<DialogButton style={{ width: 'auto', minWidth: 140 }} onClick={() => (control.current.stopped = true)}>
							{t('bulk.stop')}
						</DialogButton>
					</Focusable>
				)}
			</Focusable>
		);
	} else if (phase.name === 'done') {
		body = (
			<Focusable flow-children="column" style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 640 }}>
				<div>{t('bulk.done', { ok: phase.ok, failed: phase.failed })}</div>
				<Focusable flow-children="row" style={{ display: 'flex', gap: 8 }}>
					<DialogButton style={{ width: 'auto', minWidth: 160 }} disabled={!phase.ok} onClick={undoAll}>
						{t('bulk.undoAll')}
					</DialogButton>
					<DialogButton style={{ width: 'auto', minWidth: 160 }} onClick={() => setPhase({ name: 'setup' })}>
						{t('bulk.back')}
					</DialogButton>
				</Focusable>
			</Focusable>
		);
	} else {
		body = (
			<Focusable flow-children="column" style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 640 }}>
				<div>{t('bulk.undone', { n: phase.n })}</div>
				<DialogButton style={{ width: 'auto', alignSelf: 'flex-start', minWidth: 160 }} onClick={() => setPhase({ name: 'setup' })}>
					{t('bulk.back')}
				</DialogButton>
			</Focusable>
		);
	}

	return (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '12px 16px', height: '100%', boxSizing: 'border-box', minHeight: 0 }}>
			<div style={{ fontSize: 20, fontWeight: 600 }}>{t('bulk.title')}</div>
			{body}
		</div>
	);
}

function RowView({ row, onToggle }: { row: BulkRow; onToggle: () => void }) {
	const kinds = ASSETS.map((a) => a.kind).filter((k) => row.picks[k]);
	const found = kinds.length > 0;
	return (
		<Focusable
			flow-children="row"
			onActivate={found ? onToggle : undefined}
			onClick={found ? onToggle : undefined}
			style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 10px', background: 'rgba(255,255,255,0.04)', borderRadius: 3, opacity: row.enabled ? 1 : 0.55, cursor: found ? 'pointer' : 'default' }}
		>
			<Toggle value={row.enabled} disabled={!found} onChange={onToggle} />
			<span style={{ width: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.name}</span>
			{found ? (
				<div style={{ display: 'flex', gap: 8, flex: 1, alignItems: 'center', overflow: 'hidden' }}>
					{kinds.map((k) => {
						const p = row.picks[k]!;
						return (
							<div key={k} title={`${t(`asset.${k}` as Key)} · ${p.source}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
								<RemoteImage src={p.thumb} style={{ height: 40, maxWidth: 90, objectFit: 'contain', background: 'rgba(0,0,0,0.3)' }} />
								<span style={{ fontSize: 10, color: '#8b929a' }}>{t(`asset.${k}` as Key)}</span>
							</div>
						);
					})}
				</div>
			) : (
				<span style={{ flex: 1, color: '#8b929a' }}>{t('bulk.notFound')}</span>
			)}
			{row.result && <span style={{ color: row.result === 'ok' ? '#5ba32b' : '#d94126' }}>{row.result === 'ok' ? '✓' : '!'}</span>}
		</Focusable>
	);
}
