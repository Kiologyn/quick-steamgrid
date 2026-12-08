import { ModalRoot, Router, showModal } from 'millennium';
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { EUIMODE_GAMEPAD, uiMode } from './app';

// Desktop: a separate, resizable Steam popup window. Big Picture: a full-screen page.

export const ROUTE = '/quick-steamgrid/artwork';

// Millennium has no useParams, so the Big Picture page reads what to show from here.
let pageContent: ReactNode = null;
const pageListeners = new Set<() => void>();

/** The window Steam itself passes to showModal: the active Steam window, else the main one. */
function parentWindow(): Window {
	const w = window as any;
	return w.SteamUIStore?.ActiveWindowInstance?.BrowserWindow ?? w.g_PopupManager?.GetExistingPopup?.('SP Desktop_uid0')?.m_popup?.window ?? window;
}

const RESIZABLE = 16; // EPopupCreationFlags.Resizable
const MIN_WIDTH = 760;
const MIN_HEIGHT = 520;

/**
 * Steam opens dialog popups without the resizable flag and has no option for it.
 * Its popup manager creates them with window.open("about:blank?createflags=N&…"),
 * so add the flag to the next such call.
 */
function allowResizeOfNextPopup() {
	const targets = [...new Set([window, parentWindow()])] as any[];
	const originals = targets.map((w) => w.open);
	const restore = () => targets.forEach((w, i) => w.open === patched[i] && (w.open = originals[i]));
	const patched = targets.map((_w, i) =>
		function (this: unknown, url?: string | URL, ...rest: unknown[]) {
			if (typeof url === 'string' && /[?&]createflags=\d+/.test(url)) {
				url = url.replace(/([?&]createflags=)(\d+)/, (_m, k: string, n: string) => k + (Number(n) | RESIZABLE));
				if (!/[?&]minwidth=/.test(url)) url += `&minwidth=${MIN_WIDTH}&minheight=${MIN_HEIGHT}`;
				restore();
			}
			return originals[i].call(this, url, ...rest);
		},
	);
	targets.forEach((w, i) => (w.open = patched[i]));
	setTimeout(restore, 5000);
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
		// Resize grip and minimum size of the popup (works only with the resizable flag).
		try {
			const win = (ref.current?.ownerDocument.defaultView as any)?.SteamClient?.Window;
			win?.SetMinSize?.(MIN_WIDTH, MIN_HEIGHT);
			win?.SetResizeGrip?.(16, 16);
		} catch (e) {
			console.warn('[Quick SteamGrid] could not set the resize grip', e);
		}
	}, []);
	return (
		<div ref={ref} style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
			{children}
		</div>
	);
}

// Big Picture draws its header (~40px) and button legend (~40px) over the page.
export function Page() {
	const content = useSyncExternalStore(
		(cb) => (pageListeners.add(cb), () => pageListeners.delete(cb)),
		() => pageContent,
	);
	return <div style={{ padding: '48px 24px 52px', height: '100vh', boxSizing: 'border-box', display: 'flex', flexDirection: 'column' }}>{content}</div>;
}

/** Opens `content` in its own window on the desktop, or as a page in Big Picture. */
export async function openWindow(title: string, content: ReactNode) {
	if ((await uiMode()) === EUIMODE_GAMEPAD) {
		pageContent = content;
		pageListeners.forEach((l) => l());
		Router.Navigate(ROUTE);
		return;
	}
	const Modal = ({ closeModal }: { closeModal?: () => void }) => (
		<ModalRoot closeModal={closeModal} bAllowFullSize>
			<Stretch>{content}</Stretch>
		</ModalRoot>
	);
	allowResizeOfNextPopup();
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
