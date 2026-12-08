import { toaster } from 'millennium';
import { useState } from 'react';
import { en } from '../i18n/en';
import { t, type Key } from '../i18n';
import { downloadImage } from '../sgdb/api';

export const ACCENT = '#1a9fff';

/** A backend error code in words. */
export function errorText(code: string): string {
	const key = `error.${code}` as Key;
	return key in en ? t(key) : t('error.unknown', { code });
}

export function notify(body: string) {
	try {
		toaster.toast({ title: 'Quick SteamGrid', body, duration: 4000 });
	} catch {
		console.log('[Quick SteamGrid]', body);
	}
}

/**
 * <img> that falls back to loading through the backend: the Steam UI may refuse
 * some image hosts directly.
 */
export function RemoteImage({ src, style, alt = '' }: { src: string; style?: React.CSSProperties; alt?: string }) {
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
