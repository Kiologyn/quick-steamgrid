import { DialogButton, Dropdown, Field, Focusable, ToggleField } from 'millennium';
import { MOTIONS } from '../core/assets';
import { deepForgetAll, deepPlaceAll } from '../core/icons';
import { saveSetting, useSettings } from '../core/settings';
import { t, useLanguage, type Key } from '../i18n';
import { openBulk } from '../menuActions';
import { DataSettings } from './DataSettings';
import { KeyField } from './KeyField';

/** Steam's OFF | ON switch, for more than two choices. */
function Segments<T extends string>({ options, value, onChange }: { options: { data: T; label: string }[]; value: T; onChange: (v: T) => void }) {
	return (
		<Focusable flow-children="row" style={{ display: 'flex', borderRadius: 3, overflow: 'hidden' }}>
			{options.map((o) => {
				const on = o.data === value;
				return (
					<DialogButton
						key={o.data}
						onClick={() => !on && onChange(o.data)}
						style={{
							width: 'auto',
							minWidth: 66,
							height: 30,
							margin: 0,
							padding: '0 14px',
							borderRadius: 0,
							fontSize: 14,
							lineHeight: '30px',
							textTransform: 'uppercase',
							whiteSpace: 'nowrap',
							background: on ? '#2d73ff' : '#3a3f48',
							color: on ? '#fff' : '#8d9197',
						}}
					>
						{o.label}
					</DialogButton>
				);
			})}
		</Focusable>
	);
}

/** The plugin's page in Millennium's settings. */
export function SettingsPage() {
	useLanguage();
	const s = useSettings();
	if (!s) return null;
	return (
		<>
			<Field description={t('settings.about', { item: `Quick SteamGrid → ${t('menu.artwork')}` })} />
			<KeyField />
			<Field label={t('settings.language')}>
				<Dropdown
					rgOptions={[
						{ data: 'auto', label: t('settings.language.auto') },
						{ data: 'ru', label: 'Русский' },
						{ data: 'en', label: 'English' },
					]}
					selectedOption={s.language}
					onChange={(o) => saveSetting('language', o.data)}
				/>
			</Field>
			<Field label={t('settings.motion')} description={t('settings.motion.description')}>
				<Segments options={MOTIONS.map((m) => ({ data: m, label: t(`motion.${m}` as Key) }))} value={s.motion} onChange={(m) => saveSetting('motion', m)} />
			</Field>
			<ToggleField label={t('settings.nsfw')} checked={s.nsfw} onChange={(v) => saveSetting('nsfw', v)} />
			<ToggleField label={t('settings.humor')} checked={s.humor} onChange={(v) => saveSetting('humor', v)} />
			<ToggleField
				label={t('settings.deepIcons')}
				description={t('settings.deepIcons.description')}
				checked={s.deepIcons}
				onChange={async (v) => {
					const r = await saveSetting('deepIcons', v);
					if (r.ok) v ? deepPlaceAll() : deepForgetAll();
				}}
			/>
			<Field label={t('settings.bulk')} description={t('settings.bulk.description')}>
				<DialogButton style={{ width: 'auto', minWidth: 140 }} onClick={() => openBulk()}>
					{t('settings.open')}
				</DialogButton>
			</Field>
			<DataSettings />
		</>
	);
}
