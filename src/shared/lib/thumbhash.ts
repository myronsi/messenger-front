const cache = new Map<string, string | null>();
const MAX_CACHED = 400;

const decodeBase64 = (value: string) => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

export const thumbHashAspect = (hash: Uint8Array) => {
  const header = hash[3];
  const hasAlpha = hash[2] & 0x80;
  const landscape = hash[4] & 0x80;
  const lx = landscape ? (hasAlpha ? 5 : 7) : header & 7;
  const ly = landscape ? header & 7 : (hasAlpha ? 5 : 7);
  return lx / ly;
};

export const thumbHashToRGBA = (hash: Uint8Array) => {
  const header24 = hash[0] | (hash[1] << 8) | (hash[2] << 16);
  const header16 = hash[3] | (hash[4] << 8);
  const lDC = (header24 & 63) / 63;
  const pDC = ((header24 >> 6) & 63) / 31.5 - 1;
  const qDC = ((header24 >> 12) & 63) / 31.5 - 1;
  const lScale = ((header24 >> 18) & 31) / 31;
  const hasAlpha = (header24 >> 23) !== 0;
  const pScale = ((header16 >> 3) & 63) / 63;
  const qScale = ((header16 >> 9) & 63) / 63;
  const landscape = (header16 >> 15) !== 0;
  const lx = Math.max(3, landscape ? (hasAlpha ? 5 : 7) : header16 & 7);
  const ly = Math.max(3, landscape ? header16 & 7 : (hasAlpha ? 5 : 7));
  const aDC = hasAlpha ? (hash[5] & 15) / 15 : 1;
  const aScale = (hash[5] >> 4) / 15;
  const acStart = hasAlpha ? 6 : 5;
  let acIndex = 0;
  const channel = (nx: number, ny: number, scale: number) => {
    const ac: number[] = [];
    for (let cy = 0; cy < ny; cy += 1) {
      for (let cx = cy ? 0 : 1; cx * ny < nx * (ny - cy); cx += 1) {
        const nibble = (hash[acStart + (acIndex >> 1)] >> ((acIndex & 1) << 2)) & 15;
        ac.push((nibble / 7.5 - 1) * scale);
        acIndex += 1;
      }
    }
    return ac;
  };
  const lAC = channel(lx, ly, lScale);
  const pAC = channel(3, 3, pScale * 1.25);
  const qAC = channel(3, 3, qScale * 1.25);
  const aAC = hasAlpha ? channel(5, 5, aScale) : [];
  const ratio = thumbHashAspect(hash);
  const w = Math.round(ratio > 1 ? 32 : 32 * ratio);
  const h = Math.round(ratio > 1 ? 32 / ratio : 32);
  const rgba = new Uint8ClampedArray(w * h * 4);
  const fx: number[] = [];
  const fy: number[] = [];
  for (let y = 0, i = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1, i += 4) {
      let l = lDC;
      let p = pDC;
      let q = qDC;
      let a = aDC;
      for (let cx = 0, n = Math.max(lx, hasAlpha ? 5 : 3); cx < n; cx += 1) fx[cx] = Math.cos((Math.PI / w) * (x + 0.5) * cx);
      for (let cy = 0, n = Math.max(ly, hasAlpha ? 5 : 3); cy < n; cy += 1) fy[cy] = Math.cos((Math.PI / h) * (y + 0.5) * cy);
      for (let cy = 0, j = 0; cy < ly; cy += 1) {
        for (let cx = cy ? 0 : 1, fy2 = fy[cy] * 2; cx * ly < lx * (ly - cy); cx += 1, j += 1) l += lAC[j] * fx[cx] * fy2;
      }
      for (let cy = 0, j = 0; cy < 3; cy += 1) {
        for (let cx = cy ? 0 : 1, fy2 = fy[cy] * 2; cx < 3 - cy; cx += 1, j += 1) {
          const f = fx[cx] * fy2;
          p += pAC[j] * f;
          q += qAC[j] * f;
        }
      }
      if (hasAlpha) {
        for (let cy = 0, j = 0; cy < 5; cy += 1) {
          for (let cx = cy ? 0 : 1, fy2 = fy[cy] * 2; cx < 5 - cy; cx += 1, j += 1) a += aAC[j] * fx[cx] * fy2;
        }
      }
      const b = l - (2 / 3) * p;
      const r = (3 * l - b + q) / 2;
      const g = r - q;
      rgba[i] = 255 * Math.min(1, Math.max(0, r));
      rgba[i + 1] = 255 * Math.min(1, Math.max(0, g));
      rgba[i + 2] = 255 * Math.min(1, Math.max(0, b));
      rgba[i + 3] = 255 * Math.min(1, Math.max(0, a));
    }
  }
  return { w, h, rgba };
};

const toDataURL = (w: number, h: number, rgba: Uint8ClampedArray<ArrayBuffer>) => {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.putImageData(new ImageData(rgba, w, h), 0, 0);
  return canvas.toDataURL('image/png');
};

export const placeholderDataURL = (placeholder?: string | null): string | undefined => {
  if (!placeholder) return undefined;
  if (cache.has(placeholder)) return cache.get(placeholder) ?? undefined;
  let url: string | null = null;
  try {
    const hash = decodeBase64(placeholder);
    if (hash.length >= 5) {
      const { w, h, rgba } = thumbHashToRGBA(hash);
      url = toDataURL(w, h, rgba);
    }
  } catch {
    url = null;
  }
  if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value as string);
  cache.set(placeholder, url);
  return url ?? undefined;
};

export const MAX_THUMBHASH_SIDE = 100;

type ChannelCode = { dc: number; ac: number[]; scale: number };

export const rgbaToThumbHash = (w: number, h: number, rgba: ArrayLike<number>): Uint8Array => {
  if (w < 1 || h < 1 || w > MAX_THUMBHASH_SIDE || h > MAX_THUMBHASH_SIDE) throw new Error(`${w}x${h} does not fit in ${MAX_THUMBHASH_SIDE}x${MAX_THUMBHASH_SIDE}`);
  const count = w * h;
  let avgR = 0;
  let avgG = 0;
  let avgB = 0;
  let avgA = 0;
  for (let i = 0, j = 0; i < count; i += 1, j += 4) {
    const alpha = rgba[j + 3] / 255;
    avgR += (alpha / 255) * rgba[j];
    avgG += (alpha / 255) * rgba[j + 1];
    avgB += (alpha / 255) * rgba[j + 2];
    avgA += alpha;
  }
  if (avgA) {
    avgR /= avgA;
    avgG /= avgA;
    avgB /= avgA;
  }
  const hasAlpha = avgA < count;
  const limit = hasAlpha ? 5 : 7;
  const lx = Math.max(1, Math.round((limit * w) / Math.max(w, h)));
  const ly = Math.max(1, Math.round((limit * h) / Math.max(w, h)));
  const l = new Float64Array(count);
  const p = new Float64Array(count);
  const q = new Float64Array(count);
  const a = new Float64Array(count);
  for (let i = 0, j = 0; i < count; i += 1, j += 4) {
    const alpha = rgba[j + 3] / 255;
    const r = avgR * (1 - alpha) + (alpha / 255) * rgba[j];
    const g = avgG * (1 - alpha) + (alpha / 255) * rgba[j + 1];
    const b = avgB * (1 - alpha) + (alpha / 255) * rgba[j + 2];
    l[i] = (r + g + b) / 3;
    p[i] = (r + g) / 2 - b;
    q[i] = r - g;
    a[i] = alpha;
  }
  const encode = (channel: Float64Array, nx: number, ny: number): ChannelCode => {
    let dc = 0;
    let scale = 0;
    const ac: number[] = [];
    const fx = new Float64Array(w);
    for (let cy = 0; cy < ny; cy += 1) {
      for (let cx = 0; cx * ny < nx * (ny - cy); cx += 1) {
        let f = 0;
        for (let x = 0; x < w; x += 1) fx[x] = Math.cos((Math.PI / w) * cx * (x + 0.5));
        for (let y = 0; y < h; y += 1) {
          const fy = Math.cos((Math.PI / h) * cy * (y + 0.5));
          for (let x = 0; x < w; x += 1) f += channel[x + y * w] * fx[x] * fy;
        }
        f /= count;
        if (cx || cy) {
          ac.push(f);
          scale = Math.max(scale, Math.abs(f));
        } else {
          dc = f;
        }
      }
    }
    return { dc, scale, ac: scale ? ac.map((value) => 0.5 + (0.5 / scale) * value) : ac };
  };
  const lc = encode(l, Math.max(3, lx), Math.max(3, ly));
  const pc = encode(p, 3, 3);
  const qc = encode(q, 3, 3);
  const ac = hasAlpha ? encode(a, 5, 5) : null;
  const landscape = w > h;
  const header24 = Math.round(63 * lc.dc) | (Math.round(31.5 + 31.5 * pc.dc) << 6) | (Math.round(31.5 + 31.5 * qc.dc) << 12)
    | (Math.round(31 * lc.scale) << 18) | ((hasAlpha ? 1 : 0) << 23);
  const header16 = (landscape ? ly : lx) | (Math.round(63 * pc.scale) << 3) | (Math.round(63 * qc.scale) << 9) | ((landscape ? 1 : 0) << 15);
  const hash = [header24 & 255, (header24 >> 8) & 255, header24 >> 16, header16 & 255, header16 >> 8];
  if (ac) hash.push(Math.round(15 * ac.dc) | (Math.round(15 * ac.scale) << 4));
  const start = hash.length;
  let index = 0;
  for (const values of ac ? [lc.ac, pc.ac, qc.ac, ac.ac] : [lc.ac, pc.ac, qc.ac]) {
    for (const value of values) {
      const at = start + (index >> 1);
      hash[at] = (hash[at] ?? 0) | (Math.round(15 * value) << ((index & 1) << 2));
      index += 1;
    }
  }
  return new Uint8Array(hash);
};

export const thumbHashBase64 = (hash: Uint8Array) => btoa(String.fromCharCode(...hash));
