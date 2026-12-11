import { DialogButton, Dropdown, Field, SliderField, ToggleField } from 'millennium';
import { useState } from 'react';
import { MOTIONS, type Motion } from '../core/assets';
import { deepForgetAll, deepPlaceAll } from '../core/icons';
import { saveSetting, useSettings } from '../core/settings';
import { t, useLanguage, type Key } from '../i18n';
import { openBulk } from '../menuActions';
import { DataSettings } from './DataSettings';
import { KeyField } from './KeyField';

/** Still – all – animated. Moves at once and saves on each new stop. */
function MotionSlider({ saved }: { saved: Motion }) {
	const [value, setValue] = useState(MOTIONS.indexOf(saved));
	return (
		<SliderField
			label={t('settings.motion')}
			description={t('settings.motion.description')}
			value={value}
			min={0}
			max={MOTIONS.length - 1}
			step={1}
			notchCount={MOTIONS.length}
			notchLabels={MOTIONS.map((m, i) => ({ notchIndex: i, label: t(`motion.${m}` as Key), value: i }))}
			notchTicksVisible
			onChange={(v) => {
				if (v === value || !MOTIONS[v]) return;
				setValue(v);
				saveSetting('motion', MOTIONS[v]);
			}}
		/>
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
			<MotionSlider saved={s.motion} />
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
