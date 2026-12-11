// What the bytes of an image say about it. No imports: unit-tested directly.

/** Whether base64 data is an animated WebP: a VP8X header with the animation flag. */
export function isAnimatedWebp(b64: string): boolean {
	const head = atob(b64.slice(0, 32)); // 24 bytes
	return head.slice(0, 4) === 'RIFF' && head.slice(8, 16) === 'WEBPVP8X' && (head.charCodeAt(20) & 0x02) !== 0;
}
