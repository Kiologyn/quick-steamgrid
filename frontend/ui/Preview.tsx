import { useLayoutEffect, useRef, useState } from 'react';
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

const HERO = 1920 / 620;
const CAPSULE = 2 / 3;
const HEADER = 460 / 215;
/** The wide cover is this part of the preview's height. */
const HEADER_SHARE = 0.62;
const GAP = 12;
/** Room for the outline of the active image, which sits outside its box. */
const RING = 4;
const ACTIVE: React.CSSProperties = { outline: '2px solid #1a9fff', outlineOffset: 2 };
const HOVER: React.CSSProperties = { outline: '2px solid rgba(26,159,255,0.45)', outlineOffset: 2 };

function Frame({ src, width, height, ring, pick }: { src?: string | null; width: number; height: number; ring: React.CSSProperties; pick: React.HTMLAttributes<HTMLDivElement> }) {
	return (
		<div {...pick} style={{ width, height, borderRadius: 3, overflow: 'hidden', background: EMPTY, flex: 'none', ...ring, ...pick.style }}>
			{src && <RemoteImage src={src} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
		</div>
	);
}

/** Width of the preview's box, followed as the window is resized. */
function useWidth() {
	const ref = useRef<HTMLDivElement>(null);
	const [width, setWidth] = useState(0);
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return undefined;
		const View = (el.ownerDocument.defaultView as any)?.ResizeObserver ?? ResizeObserver;
		const ro = new View(() => setWidth(el.clientWidth));
		ro.observe(el);
		setWidth(el.clientWidth);
		return () => ro.disconnect();
	}, []);
	return [ref, width] as const;
}

/**
 * Background, cover and wide cover side by side, each in its own proportions,
 * sized together to fill the width (up to `maxHeight`). With `onPick`, a click
 * on a part opens its tab.
 */
export function Preview({ images, logoPosition, name, active, onPick, maxHeight = 190 }: { images: PreviewImages; logoPosition: LogoPosition; name: string; active: AssetKind; onPick?: (kind: AssetKind) => void; maxHeight?: number }) {
	const [ref, width] = useWidth();
	const [hover, setHover] = useState<AssetKind | null>(null);
	const ring = (kind: AssetKind): React.CSSProperties => (kind === active ? ACTIVE : kind === hover ? HOVER : {});
	/** Click and hover handlers of a part; the logo sits inside the background, so its events stop there. */
	const pick = (kind: AssetKind): React.HTMLAttributes<HTMLDivElement> =>
		onPick
			? {
					style: { cursor: 'pointer' },
					onClick: (e) => {
						e.stopPropagation();
						onPick(kind);
					},
					onMouseOver: (e) => {
						e.stopPropagation();
						setHover(kind);
					},
					onMouseLeave: () => setHover(null),
				}
			: {};
	const room = Math.max(0, width - 2 * RING - 2 * GAP);
	const height = Math.max(60, Math.min(maxHeight, Math.floor(room / (HERO + CAPSULE + HEADER_SHARE * HEADER))));
	const heroW = Math.floor(height * HERO);
	const capsuleW = Math.floor(height * CAPSULE);
	const headerH = Math.floor(height * HEADER_SHARE);
	const headerW = Math.floor(headerH * HEADER);
	return (
		<div ref={ref} style={{ padding: RING, minWidth: 0 }}>
			{width > 0 && (
				<div style={{ display: 'flex', gap: GAP, alignItems: 'flex-start' }}>
					<div {...pick('hero')} style={{ position: 'relative', width: heroW, height, flex: 'none', borderRadius: 3, overflow: 'hidden', background: EMPTY, ...ring('hero'), ...pick('hero').style }}>
						{images.hero && <RemoteImage src={images.hero} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
						{images.logo && (
							<div
									{...pick('logo')}
									style={{
										...logoBox(logoPosition),
										...(active === 'logo' ? { outline: '1px dashed rgba(26,159,255,0.9)' } : hover === 'logo' ? { outline: '1px dashed rgba(26,159,255,0.5)' } : {}),
										...pick('logo').style,
									}}
								>
								<RemoteImage src={images.logo} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
							</div>
						)}
					</div>
					<Frame src={images.capsule} width={capsuleW} height={height} ring={ring('capsule')} pick={pick('capsule')} />
					<div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 'none', width: headerW }}>
						<Frame src={images.header} width={headerW} height={headerH} ring={ring('header')} pick={pick('header')} />
						<div {...pick('icon')} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px', background: 'rgba(255,255,255,0.06)', borderRadius: 3, minWidth: 0, ...ring('icon'), ...pick('icon').style }}>
							<div style={{ width: 24, height: 24, flex: 'none' }}>
								{images.icon && <RemoteImage src={images.icon} style={{ width: 24, height: 24, objectFit: 'contain', display: 'block' }} />}
							</div>
							<span style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
