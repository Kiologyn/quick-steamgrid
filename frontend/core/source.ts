import { downloadImage } from '../sgdb/api';

/** An image to apply: a URL (https or data:) or bytes already in hand. */
export type ImageSource = string | { b64: string; mime: string };

export function loadSource(src: ImageSource): Promise<{ b64: string; mime: string }> {
	return typeof src === 'string' ? downloadImage(src) : Promise.resolve(src);
}

/** Reads a File or Blob (local file, pasted image) as a data: URL. */
export function blobToDataUrl(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(reader.error ?? new Error('read_failed'));
		reader.readAsDataURL(blob);
	});
}
