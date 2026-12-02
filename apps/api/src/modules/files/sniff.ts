/** Content types V2 stores, decided from the bytes only (SPEC §7.16). */
export type SniffedType = 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf';

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const startsWith = (buf: Buffer, bytes: number[], at = 0): boolean =>
  buf.length >= at + bytes.length && bytes.every((byte, i) => buf[at + i] === byte);
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

/** PNG, JPEG, WEBP or PDF by magic bytes; anything else (SVG, HTML, executables) is null. */
export function sniffType(buf: Buffer): SniffedType | null {
  if (startsWith(buf, PNG)) return 'image/png';
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buf, ascii('RIFF')) && startsWith(buf, ascii('WEBP'), 8)) return 'image/webp';
  if (startsWith(buf, ascii('%PDF-'))) return 'application/pdf';
  return null;
}

/** Pixel size from the PNG IHDR or the first JPEG SOFn header; null when unreadable. */
export function imageSize(
  buf: Buffer,
  type: 'image/png' | 'image/jpeg',
): { width: number; height: number } | null {
  if (type === 'image/png') {
    // Signature (8) + IHDR length (4) + "IHDR" (4), then width and height.
    return buf.length >= 24 && buf.toString('ascii', 12, 16) === 'IHDR'
      ? { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
      : null;
  }

  let offset = 2;
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) return null;
    const marker = buf[offset + 1] ?? 0;
    if (marker === 0xff) {
      offset += 1; // fill byte
      continue;
    }
    const length = buf.readUInt16BE(offset + 2);
    // SOF0..SOF15, except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return offset + 9 <= buf.length
        ? { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) }
        : null;
    }
    offset += 2 + length;
  }
  return null;
}

/** Display name: basename, control characters stripped, at most 255 characters. */
export function sanitizeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const base = (name.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();

  return (base || 'file').slice(0, 255);
}
