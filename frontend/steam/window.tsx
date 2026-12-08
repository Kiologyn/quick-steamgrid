import { ModalRoot, Router, showModal } from 'millennium';
import { useEffect, useRef, type ReactNode } from 'react';
import { EUIMODE_GAMEPAD, uiMode } from './app';

// Desktop: a separate, resizable Steam popup window. Big Picture: a full-screen page.

export const ROUTE = '/quick-steamgrid/artwork';

// Millennium has no useParams, so the Big Picture page reads its appid from here.
let pageAppid = 0;
let renderPage: ((appid: number) => ReactNode) | null = null;

/** The window Steam itself passes to showModal: the active Steam window, else the main one. */
function parentWindow(): Window {
	const w = window as any;
	return w.SteamUIStore?.ActiveWindowInstance?.BrowserWindow ?? w.g_PopupManager?.GetExistingPopup?.('SP Desktop_uid0')?.m_popup?.window ?? window;
}

/**
 * Steam's dialog sizes itself to its content; stretch its ancestors to the popup
 * window so the content can use the whole window.
 */
function Stretch({ children }: { children: ReactNode }) {
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		for (let p = ref.current?.parentElement; p && p.tagName !== 'HTML'; p = p.parentElement) {
			Object.assign(p.style, { width: '100%', height: '100%', maxWidth: 'none', maxHeight: 'none', margin: '0', boxSizing: 'border-box' });
		}
	}, []);
	return (
		<div ref={ref} style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
			{children}
		</div>
	);
}

export function Page() {
	return <div style={{ padding: '56px 24px 24px', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column' }}>{renderPage?.(pageAppid)}</div>;
}

export function setPageRenderer(fn: (appid: number) => ReactNode) {
	renderPage = fn;
}

export async function openWindow(appid: number, title: string, content: ReactNode) {
	if ((await uiMode()) === EUIMODE_GAMEPAD) {
		pageAppid = appid;
		Router.Navigate(ROUTE);
		return;
	}
	const Modal = ({ closeModal }: { closeModal?: () => void }) => (
		<ModalRoot closeModal={closeModal} bAllowFullSize>
			<Stretch>{content}</Stretch>
		</ModalRoot>
	);
	const res: any = showModal(<Modal />, parentWindow(), {
		strTitle: title,
		bForcePopOut: true,
		popupWidth: 1100,
		popupHeight: 760,
		bHideMainWindowForPopouts: false,
	});
	// Steam's showModal is async: its errors arrive as a rejected promise.
	if (typeof res?.then === 'function') res.catch((e: unknown) => console.error('[Quick SteamGrid] could not open the window', e));
}
