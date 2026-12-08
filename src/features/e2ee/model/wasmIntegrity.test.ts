import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { fetchVerifiedWasm, initVerifiedWasm, isWasmIntegrityFailure, WasmIntegrityError } from './wasmIntegrity';

const wasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x2a, 0x17]);
const integrity = `sha384-${createHash('sha384').update(wasm).digest('base64')}`;
const readBlob = (blob: Blob) => new Promise<Uint8Array>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
  reader.onerror = () => reject(reader.error);
  reader.readAsArrayBuffer(blob);
});
const serve = (bytes: Uint8Array, status = 200) => vi.fn(async () => new Response(bytes.slice(), { status })) as unknown as typeof fetch;

describe('fetchVerifiedWasm', () => {
  it('hands over the bytes as an application/wasm blob when they match the integrity', async () => {
    const fetchImpl = serve(wasm);
    const blob = await fetchVerifiedWasm('/assets/crypto.wasm', integrity, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith('/assets/crypto.wasm');
    expect(blob.type).toBe('application/wasm');
    expect(await readBlob(blob)).toEqual(wasm);
  });

  it('stops with the integrity error when one byte changed', async () => {
    const tampered = wasm.slice();
    tampered[9] ^= 0x01;
    const failure = await fetchVerifiedWasm('/assets/crypto.wasm', integrity, serve(tampered)).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WasmIntegrityError);
    expect(isWasmIntegrityFailure(new Error((failure as Error).message))).toBe(true);
  });

  it('refuses an integrity value it cannot check', async () => {
    const fetchImpl = serve(wasm);
    await expect(fetchVerifiedWasm('/assets/crypto.wasm', 'sha256-abc', fetchImpl)).rejects.toBeInstanceOf(WasmIntegrityError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('treats a network or server failure as an ordinary error the runtime retries', async () => {
    const offline = vi.fn(async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    const offlineFailure = await fetchVerifiedWasm('/assets/crypto.wasm', integrity, offline).catch((error: unknown) => error);
    const serverFailure = await fetchVerifiedWasm('/assets/crypto.wasm', integrity, serve(wasm, 503)).catch((error: unknown) => error);
    expect(isWasmIntegrityFailure(offlineFailure)).toBe(false);
    expect(isWasmIntegrityFailure(serverFailure)).toBe(false);
    expect((serverFailure as Error).message).toContain('503');
  });
});

describe('initVerifiedWasm', () => {
  it('hands the checked bytes to the loader as a blob URL and revokes it afterwards', async () => {
    const urls: string[] = [];
    const revoke = vi.spyOn(URL, 'revokeObjectURL');

    await initVerifiedWasm(async (url) => { urls.push(url); }, '/assets/crypto.wasm', integrity, serve(wasm));

    expect(urls[0]).toMatch(/^blob:/);
    expect(revoke).toHaveBeenCalledWith(urls[0]);
  });

  it('uses a data URL where blob URLs do not exist, as in a service worker', async () => {
    const createObjectURL = URL.createObjectURL;
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: undefined });
    try {
      const urls: string[] = [];
      await initVerifiedWasm(async (url) => { urls.push(url); }, '/assets/crypto.wasm', integrity, serve(wasm));
      expect(urls).toEqual([`data:application/wasm;base64,${Buffer.from(wasm).toString('base64')}`]);
    } finally {
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    }
  });

  it('encodes a module larger than one chunk the same way with and without the native encoder', async () => {
    const large = Uint8Array.from({ length: 100_003 }, (_, index) => (index * 31) & 0xff);
    const largeIntegrity = `sha384-${createHash('sha384').update(large).digest('base64')}`;
    const expected = `data:application/wasm;base64,${Buffer.from(large).toString('base64')}`;
    const createObjectURL = URL.createObjectURL;
    const prototype = Uint8Array.prototype as Uint8Array & { toBase64?: () => string };
    const native = vi.fn(function (this: Uint8Array) { return Buffer.from(this).toString('base64'); });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: undefined });
    try {
      const urls: string[] = [];
      await initVerifiedWasm(async (url) => { urls.push(url); }, '/assets/crypto.wasm', largeIntegrity, serve(large));
      Object.defineProperty(prototype, 'toBase64', { configurable: true, value: native });
      await initVerifiedWasm(async (url) => { urls.push(url); }, '/assets/crypto.wasm', largeIntegrity, serve(large));
      expect(urls).toEqual([expected, expected]);
      expect(native).toHaveBeenCalled();
    } finally {
      delete prototype.toBase64;
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    }
  });

  it('never calls the loader with bytes that fail the check', async () => {
    const tampered = wasm.slice();
    tampered[0] ^= 0x01;
    const init = vi.fn(async () => undefined);
    await expect(initVerifiedWasm(init, '/assets/crypto.wasm', integrity, serve(tampered))).rejects.toBeInstanceOf(WasmIntegrityError);
    expect(init).not.toHaveBeenCalled();
  });
});
