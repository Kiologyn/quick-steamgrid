import { DialogButton, Focusable, SteamSpinner, TextField } from 'millennium';
import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { api, type SgdbGame } from '../sgdb/api';
import { errorText, Message } from './common';

const MUTED = '#8b929a';

/** Search SteamGridDB by name and pick the game. Searches for the initial name right away. */
export function GamePicker({ initial, onPick, onCancel }: { initial: string; onPick: (g: SgdbGame) => void; onCancel?: () => void }) {
	const [term, setTerm] = useState(initial);
	const [games, setGames] = useState<SgdbGame[] | null>(null);
	const [error, setError] = useState('');
	const [busy, setBusy] = useState(false);

	const search = async (text = term) => {
		if (!text.trim()) return;
		setBusy(true);
		setError('');
		const r = await api.search(text);
		if (r.ok) setGames(r.games);
		else setError(errorText(r.error));
		setBusy(false);
	};

	useEffect(() => {
		search(initial);
	}, []);

	return (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '12px 0', flex: 1, minHeight: 0 }}>
			<div style={{ color: MUTED, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('window.searchGame')}</div>
			<Focusable flow-children="row" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
				<div style={{ flex: 1, minWidth: 0 }}>
					<TextField value={term} bShowClearAction onChange={(e) => setTerm(e.currentTarget.value)} onKeyDown={(e) => e.key === 'Enter' && search()} />
				</div>
				<DialogButton style={{ width: 'auto', minWidth: 120, margin: 0 }} disabled={busy || !term.trim()} onClick={() => search()}>
					{t('window.search')}
				</DialogButton>
				{onCancel && (
					<DialogButton style={{ width: 'auto', minWidth: 120, margin: 0 }} onClick={onCancel}>
						{t('window.cancel')}
					</DialogButton>
				)}
			</Focusable>
			{error && <div style={{ color: '#ff7b7b' }}>{error}</div>}
			{busy && !games && <SteamSpinner style={{ height: 32 }} />}
			{games && games.length === 0 && <Message>{t('window.noGames')}</Message>}
			{games && games.length > 0 && (
				<Focusable flow-children="column" style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', padding: 2 }}>
					{games.map((g) => (
						<DialogButton
							key={g.id}
							onClick={() => onPick(g)}
							style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', boxSizing: 'border-box', margin: 0, textAlign: 'left', padding: '8px 14px', minHeight: 0, fontSize: 14, flex: 'none' }}
						>
							<span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name}</span>
							{g.verified && <span style={{ color: '#8fd18f', fontSize: 12, flex: 'none' }}>{t('window.verified')}</span>}
							{g.year && <span style={{ color: MUTED, fontSize: 12, minWidth: 36, textAlign: 'right', flex: 'none' }}>{g.year}</span>}
						</DialogButton>
					))}
				</Focusable>
			)}
		</div>
	);
}
