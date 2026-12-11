import { useState } from 'react';
import { isVideo } from '../core/assets';
import { en } from '../i18n/en';
import { t, type Key } from '../i18n';
import { downloadImage } from '../sgdb/api';

/**
 * For what stands below a settings field's label, one thing per line. Steam sizes
 * that area by its content and never shrinks it, so a long text would push it out of
 * Millennium's narrow column: no width of its own, but at least all there is.
 */
export const FIELD_COLUMN: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, width: 0, minWidth: '100%' };

export const ACCENT = '#1a9fff';

/** A backend error code in words. */
export function errorText(code: string): string {
	const key = `error.${code}` as Key;
	return key in en ? t(key) : t('error.unknown', { code });
}

/**
 * An image, or the silent looped video SteamGridDB has as the thumbnail of an
 * animated one. `fallback` is shown when the video cannot be played.
 */
export function RemoteImage({ src, style, alt, fallback }: { src: string; style?: React.CSSProperties; alt?: string; fallback?: string }) {
	const [broken, setBroken] = useState('');
	if (!isVideo(src)) return <RemoteStill src={src} style={style} alt={alt} />;
	if (broken !== src) return <video key={src} src={src} autoPlay loop muted playsInline disablePictureInPicture draggable={false} onError={() => setBroken(src)} style={style} />;
	return fallback ? <RemoteStill src={fallback} style={style} alt={alt} /> : <div style={{ ...style, background: 'rgba(255,255,255,0.04)' }} />;
}

/**
 * <img> that falls back to loading through the backend: the Steam UI may refuse
 * some image hosts directly.
 */
function RemoteStill({ src, style, alt = '' }: { src: string; style?: React.CSSProperties; alt?: string }) {
	const [url, setUrl] = useState(src);
	const [failed, setFailed] = useState(false);
	const [prev, setPrev] = useState(src);
	if (src !== prev) {
		setPrev(src);
		setUrl(src);
		setFailed(false);
	}
	const onError = () => {
		if (url !== src || failed) return setFailed(true);
		if (!src.startsWith('https://')) return setFailed(true);
		downloadImage(src)
			.then(({ b64, mime }) => setUrl(`data:${mime};base64,${b64}`))
			.catch(() => setFailed(true));
	};
	if (failed) return <div style={{ ...style, background: 'rgba(255,255,255,0.04)' }} />;
	return <img src={url} alt={alt} loading="lazy" draggable={false} onError={onError} style={style} />;
}

export function Message({ children }: { children: React.ReactNode }) {
	return <div style={{ padding: '32px 8px', textAlign: 'center', color: '#8b929a', lineHeight: 1.5 }}>{children}</div>;
}
