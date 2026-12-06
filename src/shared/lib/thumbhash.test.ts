import { describe, expect, it } from 'vitest';
import { placeholderDataURL, rgbaToThumbHash, thumbHashAspect, thumbHashToRGBA } from './thumbhash';

const SERVER_RED_400X200 = '2WoDBID0xJuEh4h2d3fwfkq/mA==';
const bytes = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

describe('thumbhash', () => {
  it('decodes a hash made by the server into the right shape and colour', () => {
    const hash = bytes(SERVER_RED_400X200);
    expect(thumbHashAspect(hash)).toBeGreaterThan(1.5);
    const { w, h, rgba } = thumbHashToRGBA(hash);
    expect(w).toBe(32);
    expect(h).toBeLessThan(20);
    let r = 0;
    let g = 0;
    let b = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      r += rgba[i];
      g += rgba[i + 1];
      b += rgba[i + 2];
    }
    const pixels = rgba.length / 4;
    expect(r / pixels).toBeGreaterThan(180);
    expect(g / pixels).toBeLessThan(90);
    expect(b / pixels).toBeLessThan(90);
  });

  it('gives nothing for missing or broken placeholders', () => {
    expect(placeholderDataURL(undefined)).toBeUndefined();
    expect(placeholderDataURL('!!not base64!!')).toBeUndefined();
    expect(placeholderDataURL('AAA=')).toBeUndefined();
  });

  const average = (rgba: ArrayLike<number>, from: number, to: number, w: number) => {
    const sum = [0, 0, 0];
    let count = 0;
    for (let i = 0; i < rgba.length / 4; i += 1) {
      const x = i % w;
      if (x < from || x >= to) continue;
      sum[0] += rgba[i * 4];
      sum[1] += rgba[i * 4 + 1];
      sum[2] += rgba[i * 4 + 2];
      count += 1;
    }
    return sum.map((value) => value / count);
  };

  const image = (w: number, h: number, colorAt: (x: number) => number[]) => {
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) rgba.set(colorAt(i % w), i * 4);
    return rgba;
  };

  it('encodes pixels into a hash that decodes to the same colour and shape', () => {
    const hash = rgbaToThumbHash(100, 50, image(100, 50, () => [30, 140, 220, 255]));
    expect(thumbHashAspect(hash)).toBeGreaterThan(1.5);
    expect(hash[2] & 0x80).toBe(0);
    const { w, rgba } = thumbHashToRGBA(hash);
    const [r, g, b] = average(rgba, 0, w, w);
    expect(Math.abs(r - 30)).toBeLessThan(10);
    expect(Math.abs(g - 140)).toBeLessThan(10);
    expect(Math.abs(b - 220)).toBeLessThan(10);
  });

  it('keeps where the colours are', () => {
    const hash = rgbaToThumbHash(60, 60, image(60, 60, (x) => (x < 30 ? [230, 20, 20, 255] : [20, 20, 230, 255])));
    expect(thumbHashAspect(hash)).toBe(1);
    const { w, rgba } = thumbHashToRGBA(hash);
    const left = average(rgba, 0, Math.floor(w / 3), w);
    const right = average(rgba, w - Math.floor(w / 3), w, w);
    expect(left[0]).toBeGreaterThan(left[2] + 60);
    expect(right[2]).toBeGreaterThan(right[0] + 60);
  });

  it('marks transparency and refuses images over 100 px', () => {
    const hash = rgbaToThumbHash(10, 20, image(10, 20, (x) => [200, 200, 0, x < 5 ? 0 : 255]));
    expect(hash[2] & 0x80).toBe(0x80);
    expect(thumbHashAspect(hash)).toBeLessThan(1);
    expect(() => rgbaToThumbHash(101, 1, new Uint8Array(404))).toThrow();
  });
});
