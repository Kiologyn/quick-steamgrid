import { DialogButton, Focusable, TextField } from 'millennium';
import { useState } from 'react';
import { t } from '../i18n';
import { api, type SgdbGame } from '../sgdb/api';
import { errorText, Message } from './common';

/** Search SteamGridDB by name and pick the game. */
export function GamePicker({ initial, onPick, onCancel }: { initial: string; onPick: (g: SgdbGame) => void; onCancel?: () => void }) {
	const [term, setTerm] = useState(initial);
	const [games, setGames] = useState<SgdbGame[] | null>(null);
	const [error, setError] = useState('');
	const [busy, setBusy] = useState(false);

	const search = async () => {
		setBusy(true);
		setError('');
		const r = await api.search(term);
		if (r.ok) setGames(r.games);
		else setError(errorText(r.error));
		setBusy(false);
	};

	return (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '8px 0' }}>
			<Focusable flow-children="row" style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
				<div style={{ flex: 1 }}>
					<TextField
						label={t('window.searchGame')}
						value={term}
						focusOnMount
						onChange={(e) => setTerm(e.currentTarget.value)}
						onKeyDown={(e) => e.key === 'Enter' && search()}
					/>
				</div>
				<DialogButton style={{ width: 'auto', minWidth: 120 }} disabled={busy || !term.trim()} onClick={search}>
					{t('window.search')}
				</DialogButton>
				{onCancel && (
					<DialogButton style={{ width: 'auto', minWidth: 100 }} onClick={onCancel}>
						✕
					</DialogButton>
				)}
			</Focusable>
			{error && <div style={{ color: '#ff7b7b' }}>{error}</div>}
			{games && games.length === 0 && <Message>{t('window.noGames')}</Message>}
			{games && games.length > 0 && (
				<Focusable flow-children="column" style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 320, overflowY: 'auto' }}>
					{games.map((g) => (
						<DialogButton key={g.id} style={{ textAlign: 'left' }} onClick={() => onPick(g)}>
							{g.name}
							{g.year ? ` (${g.year})` : ''}
							{g.verified ? ' ✓' : ''}
						</DialogButton>
					))}
				</Focusable>
			)}
			{!games && !error && <div style={{ color: '#8b929a', fontSize: 12 }}>{t('window.searchHint')}</div>}
		</div>
	);
}
