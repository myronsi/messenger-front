export const RELEASES_URL = 'https://github.com/myronsi/messenger-front/releases';

export const releaseUrl = (version: string) => `${RELEASES_URL}/tag/v${version}`;

export const entryScriptUrl = (doc: Document = document) => {
  const script = doc.querySelector<HTMLScriptElement>('script[type="module"][src][integrity]')
    ?? doc.querySelector<HTMLScriptElement>('script[type="module"][src]');
  return script?.src || null;
};

const toHex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

export const entryScriptHash = async (fetchImpl: typeof fetch = fetch, doc: Document = document) => {
  const url = entryScriptUrl(doc);
  if (!url) return null;
  const response = await fetchImpl(url);
  if (!response.ok) return null;
  return toHex(await crypto.subtle.digest('SHA-256', await response.arrayBuffer()));
};
