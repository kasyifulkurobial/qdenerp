import { inflateSync } from 'zlib';

/** Largest side, and most pixels, of a logo that is embedded in a document */
export const LOGO_MAX_SIDE = 2000;
const LOGO_MAX_PIXELS = 2_000_000;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };

/**
 * Whether a stored logo is safe to hand to the PDF library. pdfkit decodes some PNGs (alpha, indexed with transparency) itself: it
 * inflates the image data without a limit, re-reads EVERY IHDR chunk it meets, allocates width x height from it, rejects a scanline
 * filter byte above 4, and all of that happens in an asynchronous callback whose error is thrown outside the caller's try/catch (the
 * process exits). A PNG is therefore accepted only when it has one IHDR, contiguous image data, an interlace method of 0, and
 * image data that inflates to exactly the size the header implies with a valid filter byte on every scanline; a JPEG is only passed
 * through (it is embedded as it is, without decoding).
 */
export function isSafeLogoImage(buf: Buffer): boolean {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  if (buf.length < 8 + 12 + 13 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) return false;
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = -1;
  let bitDepth = 0;
  let sawEnd = false;
  let first = true;
  // IDAT chunks have to follow each other: 0 = not started, 1 = inside the run, 2 = the run ended
  let dataState = 0;
  const data: Buffer[] = [];
  let dataBytes = 0;
  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('latin1', offset + 4, offset + 8);
    const body = offset + 8;
    if (length > buf.length || body + length + 4 > buf.length) return false;
    if (first) {
      if (type !== 'IHDR' || length !== 13) return false;
      width = buf.readUInt32BE(body);
      height = buf.readUInt32BE(body + 4);
      bitDepth = buf[body + 8]!;
      colorType = buf[body + 9]!;
      const interlace = buf[body + 12]!;
      if (!(width > 0 && height > 0) || width > LOGO_MAX_SIDE || height > LOGO_MAX_SIDE || width * height > LOGO_MAX_PIXELS) return false;
      if (!(colorType in CHANNELS) || !DEPTHS[colorType]!.includes(bitDepth) || buf[body + 10] !== 0 || buf[body + 11] !== 0) return false;
      // An interlaced image is decoded in seven passes that the size check below does not model: refuse it
      if (interlace !== 0) return false;
      first = false;
    } else if (type === 'IHDR') {
      return false;
    } else if (type === 'IDAT') {
      if (dataState === 2) return false;
      dataState = 1;
      data.push(buf.subarray(body, body + length));
      dataBytes += length;
    } else {
      if (dataState === 1) dataState = 2;
      if (type === 'IEND') {
        sawEnd = true;
        break;
      }
    }
    offset = body + length + 4;
  }
  if (first || !sawEnd || dataBytes === 0) return false;
  // What the image data inflates to: one filter byte plus the packed row, for every row
  const rowBytes = 1 + Math.ceil((width * CHANNELS[colorType]! * bitDepth) / 8);
  const expected = rowBytes * height;
  try {
    const raw = inflateSync(Buffer.concat(data, dataBytes), { maxOutputLength: expected });
    if (raw.length !== expected) return false;
    for (let row = 0; row < height; row++) if (raw[row * rowBytes]! > 4) return false;
    return true;
  } catch {
    return false;
  }
}
