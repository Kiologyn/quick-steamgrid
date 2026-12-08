import { DialogButton, Dropdown, Field, Focusable } from 'millennium';
import { useEffect, useState } from 'react';
import { loadIcons } from '../core/icons';
import { loadSettings, saveSkip, useSettings } from '../core/settings';
import { t } from '../i18n';
import { api } from '../sgdb/api';
import { SteamClient, appName } from '../steam/app';
import { accountId } from '../steam/icons';
import { errorText } from './common';

const button: React.CSSProperties = { width: 'auto', minWidth: 140 };

function openFolder(path: string) {
	try {
		SteamClient.System.OpenLocalDirectoryInSystemExplorer(path);
	} catch (e) {
		console.warn('[Quick SteamGrid] could not open the folder', e);
	}
}

/** A button that shows the outcome of its action next to it. */
function Action({ label, run, disabled }: { label: string; run: () => Promise<string>; disabled?: boolean }) {
	const [busy, setBusy] = useState(false);
	const [note, setNote] = useState('');
	const click = async () => {
		setBusy(true);
		try {
			setNote(await run());
		} catch (e) {
			setNote(errorText(e instanceof Error ? e.message : String(e)));
		}
		setBusy(false);
	};
	return (
		<span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
			{note && <span style={{ color: '#8b929a', fontSize: 12, maxWidth: 360 }}>{note}</span>}
			<DialogButton style={button} disabled={busy || disabled} onClick={click}>
				{label}
			</DialogButton>
		</span>
	);
}

const must = <T extends { ok: boolean; error?: string }>(r: T) => {
	if (!r.ok) throw new Error(r.error);
	return r as Extract<T, { ok: true }>;
};

/** Export and import, cache, history and the skip list. */
export function DataSettings() {
	const s = useSettings();
	const [exports, setExports] = useState<string[]>([]);
	const [folder, setFolder] = useState('');
	const [chosen, setChosen] = useState('');

	const refresh = async () => {
		const e = await api.dataExports();
		setExports(e.exports);
		setFolder(e.folder);
		setChosen((c) => (e.exports.includes(c) ? c : (e.exports[0] ?? '')));
	};
	useEffect(() => {
		refresh();
	}, []);

	const skipped = Object.keys(s?.skip ?? {}).map(Number);

	return (
		<>
			<Field label={t('settings.data')} bottomSeparator="none" />
			<Field label={t('settings.export')} description={t('settings.export.description')}>
				<Action
					label={t('settings.export')}
					run={async () => {
						const r = must(await api.dataExport(accountId()));
						await refresh();
						openFolder(r.path);
						return t('settings.export.done', { files: r.files, path: r.name });
					}}
				/>
			</Field>
			<Field label={t('settings.import')}>
				<Focusable flow-children="row" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
					{exports.length ? (
						<>
							<Dropdown rgOptions={exports.map((e) => ({ data: e, label: e }))} selectedOption={chosen} onChange={(o) => setChosen(o.data)} />
							<Action
								label={t('settings.import')}
								disabled={!chosen}
								run={async () => {
									const r = must(await api.dataImport(accountId(), chosen));
									await loadSettings(true);
									await loadIcons();
									return t('settings.import.done', { files: r.files });
								}}
							/>
						</>
					) : (
						<span style={{ color: '#8b929a' }}>{t('settings.import.none')}</span>
					)}
				</Focusable>
			</Field>
			<Field label={t('settings.history')}>
				<Action
					label={t('settings.history.clear')}
					run={async () => {
						must(await api.historyClear());
						return t('settings.history.cleared');
					}}
				/>
			</Field>
			<Field label={t('settings.cache')}>
				<Action label={t('settings.cache')} run={async () => t('settings.cache.done', { n: must(await api.cleanCache()).removed })} />
			</Field>
			<Field label={t('settings.folder')}>
				<DialogButton style={button} disabled={!folder} onClick={() => openFolder(folder)}>
					{t('settings.open')}
				</DialogButton>
			</Field>
			<Field label={t('settings.skip')} description={skipped.length ? undefined : t('settings.skip.none')} />
			{skipped.map((appid) => (
				<Field key={appid} label={appName(appid)} indentLevel={1}>
					<DialogButton style={button} onClick={() => saveSkip(appid, false)}>
						{t('settings.skip.remove')}
					</DialogButton>
				</Field>
			))}
		</>
	);
}
