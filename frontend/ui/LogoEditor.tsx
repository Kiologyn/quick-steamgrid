import { DialogButton, Dropdown, Focusable, SliderField } from 'millennium';
import { t, type Key } from '../i18n';
import { LOGO_PINS, type LogoPosition } from '../steam/logo';

/** Logo position over the background: anchor, width and height (in % of the background). */
export function LogoEditor({
	value,
	onChange,
	official,
	onSave,
	saved,
	busy,
}: {
	value: LogoPosition;
	onChange: (p: LogoPosition) => void;
	official: LogoPosition | null;
	onSave: () => void;
	/** Whether `value` is what Steam has now. */
	saved: boolean;
	busy: boolean;
}) {
	const label = (text: string) => <span style={{ color: '#8b929a', fontSize: 12, whiteSpace: 'nowrap' }}>{text}</span>;
	return (
		<Focusable flow-children="row" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', paddingBottom: 8 }}>
			{label(t('logo.position'))}
			<div style={{ minWidth: 170 }}>
				<Dropdown
					rgOptions={LOGO_PINS.map((p) => ({ data: p, label: t(`logo.pin.${p}` as Key) }))}
					selectedOption={value.pinnedPosition}
					onChange={(o) => onChange({ ...value, pinnedPosition: o.data })}
				/>
			</div>
			<div style={{ width: 200 }}>
				<SliderField label={t('logo.width')} value={Math.round(value.nWidthPct)} min={5} max={100} step={1} showValue valueSuffix="%" onChange={(v) => onChange({ ...value, nWidthPct: v })} />
			</div>
			<div style={{ width: 200 }}>
				<SliderField label={t('logo.height')} value={Math.round(value.nHeightPct)} min={5} max={100} step={1} showValue valueSuffix="%" onChange={(v) => onChange({ ...value, nHeightPct: v })} />
			</div>
			<DialogButton style={{ width: 'auto' }} disabled={!official || busy} onClick={() => official && onChange(official)}>
				{t('logo.official')}
			</DialogButton>
			<DialogButton style={{ width: 'auto' }} disabled={saved || busy} onClick={onSave}>
				{t('logo.save')}
			</DialogButton>
		</Focusable>
	);
}
