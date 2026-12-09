import { DialogButton, Focusable, SteamSpinner } from 'millennium';
import { useEffect, useState } from 'react';
import { ASSETS } from '../core/assets';
import { t, type Key } from '../i18n';
import { api, type HistoryEntry } from '../sgdb/api';
import { Message } from './common';
import { UndoIcon } from './icons';

const kindName = (type: number) => {
	const kind = ASSETS.find((a) => a.type === type)?.kind;
	return kind ? t(`asset.${kind}` as Key) : String(type);
};

/** The game's past changes, newest first; each can be undone. */
export function HistoryPanel({ appid, version, onUndo, busy }: { appid: number; version: number; onUndo: (e: HistoryEntry) => void; busy: boolean }) {
	const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
	useEffect(() => {
		let live = true;
		api.historyList(appid).then((list) => live && setEntries(list));
		return () => {
			live = false;
		};
	}, [appid, version]);

	if (!entries) return <SteamSpinner />;
	if (!entries.length) return <Message>{t('history.empty')}</Message>;
	return (
		<Focusable flow-children="column" style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '8px 0' }}>
			<div style={{ color: '#8b929a', fontSize: 12, paddingBottom: 6 }}>{t('history.hint')}</div>
			{entries.map((e) => (
				<Focusable key={e.id} flow-children="row" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 10px', background: 'rgba(255,255,255,0.04)', borderRadius: 3 }}>
					<span style={{ flex: 1 }}>
						{kindName(e.type)} <span style={{ color: '#8b929a' }}>· {new Date(e.at * 1000).toLocaleString()}</span>
						{e.run && <span style={{ color: '#8b929a' }}> · {t('history.bulk')}</span>}
					</span>
					<span style={{ color: '#8b929a', fontSize: 12 }}>{e.ext ? t('history.wasCustom') : t('history.wasDefault')}</span>
					<DialogButton style={{ width: 'auto', minWidth: 0, padding: '4px 10px' }} title={t('history.undo')} disabled={busy} onClick={() => onUndo(e)}>
						<UndoIcon />
					</DialogButton>
				</Focusable>
			))}
		</Focusable>
	);
}
