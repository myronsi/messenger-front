export const WASM_INTEGRITY_FAILED = 'e2ee_wasm_integrity_failed';

export class WasmIntegrityError extends Error {
  constructor() { super(WASM_INTEGRITY_FAILED); }
}

export const isWasmIntegrityFailure = (error: unknown) => error instanceof Error && error.message === WASM_INTEGRITY_FAILED;

const BASE64_CHUNK = 0x8000;

const base64 = (bytes: ArrayBuffer) => {
  const view = new Uint8Array(bytes) as Uint8Array & { toBase64?: () => string };
  if (typeof view.toBase64 === 'function') return view.toBase64();
  const parts: string[] = [];
  for (let start = 0; start < view.length; start += BASE64_CHUNK) {
    parts.push(String.fromCharCode(...view.subarray(start, start + BASE64_CHUNK)));
  }
  return btoa(parts.join(''));
};

export const fetchVerifiedWasm = async (url: string, integrity: string, fetchImpl: typeof fetch = fetch) => {
  const expected = /^sha384-([A-Za-z0-9+/]+={0,2})$/.exec(integrity)?.[1];
  if (!expected) throw new WasmIntegrityError();
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`The crypto module could not be loaded (HTTP ${response.status}).`);
  const bytes = await response.arrayBuffer();
  if (base64(await crypto.subtle.digest('SHA-384', bytes)) !== expected) throw new WasmIntegrityError();
  return new Blob([bytes], { type: 'application/wasm' });
};

const moduleUrl = async (wasm: Blob) => (typeof URL.createObjectURL === 'function'
  ? { url: URL.createObjectURL(wasm), done: (url: string) => URL.revokeObjectURL(url) }
  : { url: `data:application/wasm;base64,${base64(await wasm.arrayBuffer())}`, done: () => undefined });

export const initVerifiedWasm = async (
  init: (url: string) => Promise<void>, url: string, integrity: string, fetchImpl: typeof fetch = fetch,
) => {
  const loaded = await moduleUrl(await fetchVerifiedWasm(url, integrity, fetchImpl));
  try {
    await init(loaded.url);
  } finally {
    loaded.done(loaded.url);
  }
};
