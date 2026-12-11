// Windows .ico with PNG frames (supported since Vista). No imports: unit-tested directly.

/** Frame sizes of a shortcut icon: Windows picks the closest one for each place. */
export const ICO_SIZES = [256, 128, 64, 48, 32, 24, 16];

export interface IcoFrame {
	size: number;
	png: Uint8Array;
}

export function buildIco(frames: IcoFrame[]): Uint8Array {
	const headerSize = 6 + 16 * frames.length;
	const out = new Uint8Array(headerSize + frames.reduce((n, f) => n + f.png.length, 0));
	const view = new DataView(out.buffer);
	view.setUint16(0, 0, true); // reserved
	view.setUint16(2, 1, true); // type: icon
	view.setUint16(4, frames.length, true);
	let offset = headerSize;
	frames.forEach((f, i) => {
		const e = 6 + 16 * i;
		const side = f.size >= 256 ? 0 : f.size; // 0 means 256
		view.setUint8(e, side);
		view.setUint8(e + 1, side);
		view.setUint16(e + 4, 1, true); // colour planes
		view.setUint16(e + 6, 32, true); // bits per pixel
		view.setUint32(e + 8, f.png.length, true);
		view.setUint32(e + 12, offset, true);
		out.set(f.png, offset);
		offset += f.png.length;
	});
	return out;
}

/**
 * The largest PNG inside an .ico, or null. Browsers refuse an .ico whose directory
 * gives another size than the PNG has (e.g. 1024 px listed as 256), while the PNG
 * itself is fine.
 */
export function largestPng(ico: Uint8Array): Uint8Array | null {
	const view = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);
	if (ico.length < 6 || view.getUint32(0, true) !== 0x00010000) return null;
	let best: Uint8Array | null = null;
	let bestWidth = 0;
	for (let i = 0; i < view.getUint16(4, true); i++) {
		const e = 6 + 16 * i;
		if (e + 16 > ico.length) break;
		const size = view.getUint32(e + 8, true);
		const offset = view.getUint32(e + 12, true);
		// PNG signature, then the IHDR chunk with the real width at byte 16.
		if (size < 24 || offset + size > ico.length || view.getUint32(offset) !== 0x89504e47) continue;
		const width = view.getUint32(offset + 16);
		if (width > bestWidth) {
			bestWidth = width;
			best = ico.subarray(offset, offset + size);
		}
	}
	return best;
}

export function bytesToBase64(bytes: Uint8Array): string {
	let s = '';
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
	return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/**
 * Where to draw a w×h image inside a square of `size`: whole image visible, centred
 * (icons are square; a wide logo must not be cropped).
 */
export function fitSquare(w: number, h: number, size: number): { x: number; y: number; w: number; h: number } {
	const scale = size / Math.max(w, h, 1);
	const dw = Math.round(w * scale);
	const dh = Math.round(h * scale);
	return { x: Math.floor((size - dw) / 2), y: Math.floor((size - dh) / 2), w: dw, h: dh };
}
