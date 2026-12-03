import { imageSize, sanitizeFileName, sniffType } from './sniff';

/** A minimal PNG header: signature + IHDR with the given size. */
function pngHeader(width: number, height: number): Buffer {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

/** A minimal JPEG: SOI, an APP0 segment, then SOF0 with the given size. */
function jpegHeader(width: number, height: number): Buffer {
  const app0 = [0xff, 0xe0, 0x00, 0x04, 0x00, 0x00];
  const sof0 = [0xff, 0xc0, 0x00, 0x0b, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff];
  return Buffer.from([0xff, 0xd8, ...app0, ...sof0, 0x01, 0x01, 0x11, 0x00]);
}

describe('sniffType', () => {
  it.each([
    ['PNG', pngHeader(1, 1), 'image/png'],
    ['JPEG', jpegHeader(1, 1), 'image/jpeg'],
    ['WEBP', Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 ', 'binary'), 'image/webp'],
    ['PDF', Buffer.from('%PDF-1.7\n'), 'application/pdf'],
  ])('accepts %s', (_label, buf, type) => {
    expect(sniffType(buf)).toBe(type);
  });

  it.each([
    ['SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ['HTML', Buffer.from('<!doctype html><script>alert(1)</script>')],
    ['a renamed EXE', Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'binary')],
    ['RIFF that is not WEBP', Buffer.from('RIFF\x10\x00\x00\x00WAVEfmt ', 'binary')],
    ['an empty file', Buffer.alloc(0)],
  ])('rejects %s', (_label, buf) => {
    expect(sniffType(buf)).toBeNull();
  });
});

describe('imageSize', () => {
  it('reads PNG and JPEG dimensions', () => {
    expect(imageSize(pngHeader(640, 480), 'image/png')).toEqual({ width: 640, height: 480 });
    expect(imageSize(jpegHeader(400, 401), 'image/jpeg')).toEqual({ width: 400, height: 401 });
  });

  it('returns null for truncated headers', () => {
    expect(imageSize(pngHeader(640, 480).subarray(0, 20), 'image/png')).toBeNull();
    expect(imageSize(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]), 'image/jpeg')).toBeNull();
  });
});

describe('sanitizeFileName', () => {
  it('keeps the basename without control characters', () => {
    expect(sanitizeFileName('C:\\Users\\x\\scan.pdf')).toBe('scan.pdf');
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFileName('bad\u0000\u001fname.png')).toBe('badname.png');
    expect(sanitizeFileName('   ')).toBe('file');
    expect(sanitizeFileName(`${'a'.repeat(300)}.pdf`)).toHaveLength(255);
  });
});
