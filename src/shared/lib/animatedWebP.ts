const HEADER_BYTES = 21;

const ascii = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));

export const isAnimatedWebPHeader = (bytes: Uint8Array) => (
  bytes.length >= HEADER_BYTES && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP'
  && ascii(bytes, 12, 16) === 'VP8X' && (bytes[20] & 0x02) !== 0
);

export const isAnimatedWebP = async (file: Blob) => {
  try {
    return isAnimatedWebPHeader(new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer()));
  } catch {
    return false;
  }
};

const KEPT_CHUNKS = new Set(['VP8X', 'ICCP', 'ANIM', 'ANMF', 'ALPH', 'VP8 ', 'VP8L']);
const METADATA_FLAGS = 0x08 | 0x04;
const RIFF_HEADER = 12;
const CHUNK_HEADER = 8;

const sizeAt = (bytes: Uint8Array, at: number) => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;

export const stripWebPMetadata = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => {
  if (bytes.length < RIFF_HEADER || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 12) !== 'WEBP') throw new Error('not a WebP file');
  const end = Math.min(bytes.length, CHUNK_HEADER + sizeAt(bytes, 4));
  const kept: Uint8Array[] = [bytes.slice(0, RIFF_HEADER)];
  for (let at = RIFF_HEADER; at + CHUNK_HEADER <= end;) {
    const size = sizeAt(bytes, at + 4);
    const next = at + CHUNK_HEADER + size + (size & 1);
    if (at + CHUNK_HEADER + size > end) throw new Error('truncated WebP chunk');
    const name = ascii(bytes, at, at + 4);
    if (KEPT_CHUNKS.has(name)) {
      const chunk = bytes.slice(at, Math.min(next, end));
      if (name === 'VP8X') chunk[CHUNK_HEADER] &= ~METADATA_FLAGS;
      kept.push(chunk);
    }
    at = next;
  }
  const out = new Uint8Array(kept.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of kept) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  const riff = out.length - CHUNK_HEADER;
  out.set([riff & 255, (riff >> 8) & 255, (riff >> 16) & 255, (riff >>> 24) & 255], 4);
  return out;
};
