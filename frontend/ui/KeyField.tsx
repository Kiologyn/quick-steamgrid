import { DialogButton, Field, TextField } from 'millennium';
import { useState } from 'react';
import { saveSetting, useSettings } from '../core/settings';
import { t } from '../i18n';
import { api } from '../sgdb/api';
import { openInBrowser } from '../steam/app';
import { errorText } from './common';

const KEY_PAGE = 'https://www.steamgriddb.com/profile/preferences/api';

/** API key entry: used on the settings page and in the window when no key is saved. */
export function KeyField({ onSaved }: { onSaved?: () => void }) {
	const settings = useSettings();
	const [key, setKey] = useState('');
	const [busy, setBusy] = useState(false);
	const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

	const check = async (save: boolean) => {
		setBusy(true);
		setStatus(null);
		const r = await api.checkKey(key.trim());
		if (r.ok && save && key.trim()) {
			await saveSetting('sgdbKey', key.trim());
			setKey('');
			setStatus({ ok: true, text: `${t('key.ok')} ${t('key.saved')}` });
			onSaved?.();
		} else {
			setStatus(r.ok ? { ok: true, text: t('key.ok') } : { ok: false, text: errorText(r.error) });
		}
		setBusy(false);
	};

	const saved = settings?.hasKey ? `•••• ${settings.keyHint ?? ''}` : '';
	return (
		<Field label={t('key.title')} description={t('key.description')} childrenLayout="below">
			<div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
				<TextField value={key} bIsPassword onChange={(e) => setKey(e.currentTarget.value)} description={saved} />
				<div style={{ display: 'flex', gap: 8 }}>
					<DialogButton style={{ flex: 1 }} onClick={() => openInBrowser(KEY_PAGE)}>
						{t('key.get')}
					</DialogButton>
					<DialogButton style={{ flex: 1 }} disabled={busy || (!key.trim() && !settings?.hasKey)} onClick={() => check(false)}>
						{busy ? t('key.checking') : t('key.check')}
					</DialogButton>
					<DialogButton style={{ flex: 1 }} disabled={busy || !key.trim()} onClick={() => check(true)}>
						{t('key.save')}
					</DialogButton>
				</div>
				{status && <div style={{ color: status.ok ? '#8bc53f' : '#ff7b7b' }}>{status.text}</div>}
			</div>
		</Field>
	);
}
