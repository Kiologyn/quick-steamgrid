import type { AssetKind } from '../core/assets';
import type { LogoPin, LogoPosition } from '../steam/logo';
import { RemoteImage } from './common';

// How the game will look in the library: background with the logo where Steam puts
// it, the cover, the wide cover and the list row with the icon.

export type PreviewImages = Partial<Record<AssetKind, string | null>>;

const EMPTY = 'linear-gradient(135deg, #23262e 0%, #2f3440 100%)';

/** Where the logo box sits for each anchor, the way Steam lays it out. */
function logoBox(pos: LogoPosition): React.CSSProperties {
	const w = `${pos.nWidthPct}%`;
	const h = `${pos.nHeightPct}%`;
	const box: React.CSSProperties = { position: 'absolute', width: w, height: h, display: 'flex' };
	const place: Record<LogoPin, React.CSSProperties> = {
		BottomLeft: { left: '2%', bottom: '4%', alignItems: 'flex-end', justifyContent: 'flex-start' },
		UpperLeft: { left: '2%', top: '4%', alignItems: 'flex-start', justifyContent: 'flex-start' },
		CenterCenter: { left: '50%', top: '50%', transform: 'translate(-50%, -50%)', alignItems: 'center', justifyContent: 'center' },
		UpperCenter: { left: '50%', top: '4%', transform: 'translateX(-50%)', alignItems: 'flex-start', justifyContent: 'center' },
		BottomCenter: { left: '50%', bottom: '4%', transform: 'translateX(-50%)', alignItems: 'flex-end', justifyContent: 'center' },
	};
	return { ...box, ...place[pos.pinnedPosition] };
}

function Frame({ src, aspect, height, label, contain }: { src?: string | null; aspect: number; height: number; label: string; contain?: boolean }) {
	return (
		<div title={label} style={{ height, aspectRatio: String(aspect), borderRadius: 3, overflow: 'hidden', background: EMPTY, flex: 'none' }}>
			{src && <RemoteImage src={src} style={{ width: '100%', height: '100%', objectFit: contain ? 'contain' : 'cover', display: 'block' }} />}
		</div>
	);
}

export function Preview({ images, logoPosition, name, active, height = 150 }: { images: PreviewImages; logoPosition: LogoPosition; name: string; active: AssetKind; height?: number }) {
	const ring = (kind: AssetKind): React.CSSProperties => (kind === active ? { outline: '2px solid #1a9fff', outlineOffset: 2, borderRadius: 3 } : {});
	return (
		<div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', minWidth: 0 }}>
			<div style={{ position: 'relative', height, flex: 1, minWidth: 0, maxWidth: height * (1920 / 620), borderRadius: 3, overflow: 'hidden', background: EMPTY, ...ring('hero') }}>
				{images.hero && <RemoteImage src={images.hero} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
				{images.logo && (
					<div style={{ ...logoBox(logoPosition), ...(active === 'logo' ? { outline: '1px dashed rgba(26,159,255,0.9)' } : {}) }}>
						<RemoteImage src={images.logo} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
					</div>
				)}
			</div>
			<div style={ring('capsule')}>
				<Frame src={images.capsule} aspect={2 / 3} height={height} label="capsule" />
			</div>
			<div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 'none' }}>
				<div style={ring('header')}>
					<Frame src={images.header} aspect={460 / 215} height={Math.round(height * 0.55)} label="header" />
				</div>
				<div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px', background: 'rgba(255,255,255,0.06)', borderRadius: 3, maxWidth: Math.round(height * 0.55 * (460 / 215)), ...ring('icon') }}>
					<div style={{ width: 24, height: 24, flex: 'none' }}>
						{images.icon && <RemoteImage src={images.icon} style={{ width: 24, height: 24, objectFit: 'contain', display: 'block' }} />}
					</div>
					<span style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
				</div>
			</div>
		</div>
	);
}
