import { DialogButton, Dropdown, Field, Focusable, ToggleField } from 'millennium';
import { MOTIONS } from '../core/assets';
import { deepForgetAll, deepPlaceAll } from '../core/icons';
import { saveSetting, useSettings } from '../core/settings';
import { t, useLanguage, type Key } from '../i18n';
import { openBulk } from '../menuActions';
import { FIELD_COLUMN } from './common';
import { DataSettings } from './DataSettings';
import { KeyField } from './KeyField';

/**
 * Steam's OFF | ON switch, for more than two choices. Not made of DialogButtons:
 * Millennium's settings stretch and recolour those, so only the first one showed.
 */
function Segments<T extends string>({ options, value, onChange }: { options: { data: T; label: string }[]; value: T; onChange: (v: T) => void }) {
	return (
		<Focusable flow-children="row" style={{ display: 'flex', flexWrap: 'wrap', gap: 1, width: '100%', maxWidth: 420, borderRadius: 3, overflow: 'hidden' }}>
			{options.map((o) => {
				const on = o.data === value;
				const pick = () => !on && onChange(o.data);
				return (
					<Focusable
						key={o.data}
						onActivate={pick}
						onClick={pick}
						style={{
							flex: '1 1 auto',
							height: 30,
							padding: '0 8px',
							boxSizing: 'border-box',
							fontSize: 13,
							lineHeight: '30px',
							textAlign: 'center',
							textTransform: 'uppercase',
							whiteSpace: 'nowrap',
							cursor: 'pointer',
							background: on ? '#2d73ff' : '#3a3f48',
							color: on ? '#fff' : '#b0b4ba',
						}}
					>
						{o.label}
					</Focusable>
				);
			})}
		</Focusable>
	);
}

/** Steam leaves a gap under every switch: this one is taken off where the next row belongs to the same group. */
const JOINED = 'quick-steamgrid-joined';
/** Steam squeezes a switch's description next to it: this puts it below, over the full width. */
const DESCRIBED = 'quick-steamgrid-described';

const SWITCH_CSS = `
.${JOINED} ._DialogInputContainer { margin-bottom: 0; }
.${DESCRIBED} ._DialogInputContainer { flex-wrap: wrap; }
.${DESCRIBED} .displayColumn { display: contents; }
.${DESCRIBED} .DialogToggle_Label { flex: 1 1 0; min-width: 0; align-self: center; }
.${DESCRIBED} .DialogToggle_Description { order: 1; flex: 0 0 100%; box-sizing: border-box; padding-right: 6px; }
`;

/** The plugin's page in Millennium's settings. */
export function SettingsPage() {
	useLanguage();
	const s = useSettings();
	if (!s) return null;
	return (
		<>
			<style>{SWITCH_CSS}</style>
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
			<Field label={t('settings.motion')} description={t('settings.motion.description')} childrenLayout="below">
				<div style={FIELD_COLUMN}>
					<Segments options={MOTIONS.map((m) => ({ data: m, label: t(`motion.${m}` as Key) }))} value={s.motion} onChange={(m) => saveSetting('motion', m)} />
				</div>
			</Field>
			<div className={JOINED}>
				<ToggleField label={t('settings.nsfw')} checked={s.nsfw} onChange={(v) => saveSetting('nsfw', v)} />
			</div>
			<div className={JOINED}>
				<ToggleField label={t('settings.humor')} checked={s.humor} onChange={(v) => saveSetting('humor', v)} />
			</div>
			<ToggleField label={t('settings.epilepsy')} checked={s.epilepsy} onChange={(v) => saveSetting('epilepsy', v)} />
			<div className={DESCRIBED}>
				<ToggleField
					label={t('settings.deepIcons')}
					description={t('settings.deepIcons.description')}
					checked={s.deepIcons}
					onChange={async (v) => {
						const r = await saveSetting('deepIcons', v);
						if (r.ok) v ? deepPlaceAll() : deepForgetAll();
					}}
				/>
			</div>
			<Field label={t('settings.bulk')} description={t('settings.bulk.description')}>
				<DialogButton style={{ width: 'auto', minWidth: 140 }} onClick={() => openBulk()}>
					{t('settings.open')}
				</DialogButton>
			</Field>
			<DataSettings />
		</>
	);
}
