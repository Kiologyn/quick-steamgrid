import { DialogButton, Focusable } from 'millennium';
import { useEffect, useRef, useState } from 'react';
import { searchParams, type AssetDef, type Filters } from '../core/assets';
import { t } from '../i18n';
import { api, type SgdbImage } from '../sgdb/api';
import { ACCENT, Message, RemoteImage, errorText } from './common';

// A soft moving sheen for cards whose image is still on its way.
const SHIMMER_CSS = `@keyframes qsg-shimmer { from { background-position: 100% 0 } to { background-position: 0 0 } }`;
const SHIMMER: React.CSSProperties = {
	background: 'linear-gradient(90deg, rgba(255,255,255,0.04) 30%, rgba(255,255,255,0.10) 50%, rgba(255,255,255,0.04) 70%)',
	backgroundSize: '300% 100%',
	animation: 'qsg-shimmer 1.4s ease-in-out infinite',
};

/** Placeholder card while a page of images loads. */
function Skeleton({ aspect }: { aspect: number }) {
	return <div style={{ aspectRatio: String(aspect), borderRadius: 4, ...SHIMMER }} />;
}

const MIN_CARD: Record<string, number> = { capsule: 150, header: 260, hero: 340, logo: 220, icon: 110 };

function Card({
	aspect,
	selected,
	onSelect,
	children,
	label,
	onHover,
	empty,
}: {
	aspect: number;
	selected: boolean;
	onSelect: () => void;
	children: React.ReactNode;
	label?: string;
	/** Mouse over or gamepad focus: shown in the preview. */
	onHover?: () => void;
	/** No image to wait for: a flat card instead of the loading sheen. */
	empty?: boolean;
}) {
	return (
		<Focusable
			data-qsg-card=""
			data-qsg-selected={selected ? 'true' : undefined}
			onMouseEnter={onHover}
			onGamepadFocus={onHover}
			onActivate={onSelect}
			onClick={onSelect}
			style={{
				position: 'relative',
				aspectRatio: String(aspect),
				borderRadius: 4,
				overflow: 'hidden',
				cursor: 'pointer',
				...(empty ? { background: 'rgba(255,255,255,0.04)' } : SHIMMER),
				outline: selected ? `3px solid ${ACCENT}` : 'none',
				outlineOffset: 2,
			}}
		>
			{children}
			{label && (
				<div style={{ position: 'absolute', left: 0, top: 0, padding: '2px 8px', fontSize: 11, fontWeight: 600, background: 'rgba(0,0,0,0.7)', borderBottomRightRadius: 4 }}>
					{label}
				</div>
			)}
		</Focusable>
	);
}

const fit = (logo: boolean): React.CSSProperties => ({
	width: '100%',
	height: '100%',
	objectFit: logo ? 'contain' : 'cover',
	display: 'block',
	padding: logo ? 12 : 0,
	boxSizing: 'border-box',
});

/** Logos are often white or black: a mid-tone backdrop keeps both visible. */
const LOGO_BG = 'linear-gradient(135deg, #3b4252 0%, #5c6370 100%)';

export function ImageGrid({
	def,
	gameId,
	filters,
	current,
	selected,
	onSelect,
	onResetFilters,
	focusRequest,
	extra = [],
	onHover,
}: {
	def: AssetDef;
	gameId: number;
	filters: Filters;
	current: { url: string | null; custom: boolean };
	selected: SgdbImage | null;
	onSelect: (img: SgdbImage | null) => void;
	/** Given only when there are filters to reset. */
	onResetFilters?: () => void;
	/** Changes when the focus should move onto the selected card (after LB/RB). */
	focusRequest: number;
	/** Cards shown right after "Current" (e.g. Steam's own icon), with their label. */
	extra?: { image: SgdbImage; label: string }[];
	/** The card under the mouse or gamepad focus (null: the current image). */
	onHover?: (img: SgdbImage | null) => void;
}) {
	const [images, setImages] = useState<SgdbImage[]>([]);
	const [total, setTotal] = useState(0);
	const [page, setPage] = useState(0);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState('');
	/** SteamGridDB's total may count images it does not return: stop at an empty page. */
	const [end, setEnd] = useState(false);
	/** How many images there really are (null until counted). */
	const [available, setAvailable] = useState<number | null>(null);
	/** Of SteamGridDB's images, how many were taken down. */
	const [removed, setRemoved] = useState(0);
	const request = useRef(0);
	const sentinel = useRef<HTMLDivElement>(null);
	const params = JSON.stringify(searchParams(def, filters));
	const key = `${gameId}|${def.kind}|${params}`;
	const [loadedFor, setLoadedFor] = useState('');
	const root = useRef<HTMLDivElement>(null);
	const pendingFocus = useRef(false);

	const load = async (p: number, reset: boolean) => {
		const id = ++request.current;
		setLoading(true);
		setError('');
		const r = await api.images(def.endpoint, gameId, JSON.parse(params), p);
		if (id !== request.current) return;
		setLoading(false);
		setLoadedFor(key);
		if (!r.ok) return setError(errorText(r.error));
		setImages((prev) => {
			const fresh = reset ? r.images : r.images.filter((i) => !prev.some((x) => x.id === i.id));
			// Past the end, or a page of nothing new: stop (a page of only removed images goes on).
			if (!reset && (!r.count || (!fresh.length && r.count === r.images.length))) setEnd(true);
			return reset ? fresh : [...prev, ...fresh];
		});
		if (reset) setEnd(!r.count);
		setTotal(r.total);
		setPage(p);
	};

	useEffect(() => {
		setImages([]);
		setTotal(0);
		setEnd(false);
		setAvailable(null);
		setRemoved(0);
		load(0, true);
		let live = true;
		api.countImages(def.endpoint, gameId, JSON.parse(params)).then((r) => {
			if (!live || !r.ok) return;
			setAvailable(r.available);
			setRemoved(r.removed);
		});
		return () => {
			live = false;
		};
	}, [gameId, def.kind, params]);

	useEffect(() => {
		if (focusRequest) pendingFocus.current = true;
	}, [focusRequest]);

	// Focus the selected card once this tab's images are in; the first card if it is gone.
	useEffect(() => {
		const el = root.current;
		if (!pendingFocus.current || !el) return;
		const target = el.querySelector<HTMLElement>('[data-qsg-selected="true"]');
		if (!target && (loading || loadedFor !== key)) return;
		pendingFocus.current = false;
		(target ?? el.querySelector<HTMLElement>('[data-qsg-card]'))?.focus();
	});

	const more = images.length < (available ?? total) && !end;
	// Load the next page when the end of the grid scrolls into view.
	useEffect(() => {
		const el = sentinel.current;
		if (!el || !more || loading) return undefined;
		const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && load(page + 1, false), { rootMargin: '400px' });
		io.observe(el);
		return () => io.disconnect();
	}, [more, loading, page, images.length]);

	// Logos and icons are transparent: a mid-tone backdrop and no cropping.
	const logo = def.kind === 'logo' || def.kind === 'icon';
	const picture = (src: string, fallback?: string) => (
		<div style={{ width: '100%', height: '100%', background: logo ? LOGO_BG : undefined }}>
			<RemoteImage src={src} fallback={fallback} style={fit(logo)} />
		</div>
	);
	return (
		<div ref={root} onMouseLeave={() => onHover?.(null)}>
			<style>{SHIMMER_CSS}</style>
			<Focusable
				flow-children="grid"
				style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${MIN_CARD[def.kind]}px, 1fr))`, gap: 12, padding: 8 }}
			>
				<Card
					aspect={def.aspect}
					selected={selected === null}
					onSelect={() => onSelect(null)}
					onHover={() => onHover?.(null)}
					label={current.custom ? t('grid.current') : t('grid.default')}
					empty={!current.url}
				>
					{current.url ? (
						picture(current.url)
					) : (
						<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8b929a', fontSize: 13 }}>{t('grid.none')}</div>
					)}
				</Card>
				{[...extra, ...images.map((image) => ({ image, label: '' }))].map(({ image, label }) => (
					<Card
						key={image.id}
						aspect={def.aspect}
						selected={selected?.id === image.id}
						onSelect={() => onSelect(image)}
						onHover={() => onHover?.(image)}
						label={label || undefined}
					>
						{picture(image.thumb || image.url, image.url)}
					</Card>
				))}
				{loading && Array.from({ length: images.length ? 6 : 12 }, (_, i) => <Skeleton key={`s${i}`} aspect={def.aspect} />)}
			</Focusable>
			<div ref={sentinel} />
			<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 12, color: '#8b929a' }}>
				{!loading && error && (
					<>
						<span style={{ color: '#ff7b7b' }}>{error}</span>
						<DialogButton style={{ width: 'auto' }} onClick={() => load(images.length ? page + 1 : 0, !images.length)}>
							{t('error.retry')}
						</DialogButton>
					</>
				)}
				{!loading && !error && images.length === 0 && (
					<Message>
						{onResetFilters ? (
							<>
								{t('grid.empty')}{' '}
								<DialogButton style={{ width: 'auto', display: 'inline-block', marginLeft: 8 }} onClick={onResetFilters}>
									{t('grid.resetFilters')}
								</DialogButton>
							</>
						) : more ? null : removed > 0 ? (
							t('grid.allRemoved')
						) : (
							t('grid.none.sgdb')
						)}
					</Message>
				)}
				{!loading && !error && images.length > 0 && (
					<>
						<span>
							{t('grid.count', { shown: images.length, total: !more ? images.length : (available ?? '…') })}
							{removed > 0 && ` ${t('grid.removed', { n: removed })}`}
						</span>
						{more && (
							<DialogButton style={{ width: 'auto' }} onClick={() => load(page + 1, false)}>
								{t('grid.more')}
							</DialogButton>
						)}
					</>
				)}
			</div>
		</div>
	);
}
