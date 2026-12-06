import { getApiBaseUrl } from '@/shared/api/config';

export const GZIP_MIN_BYTES = 1024;

export const gzipText = async (text: string) => new Uint8Array(await new Response(
  new Response(text).body!.pipeThrough(new CompressionStream('gzip')),
).arrayBuffer());

export const sameOriginApi = (base = getApiBaseUrl(), origin = globalThis.location?.origin) => (
  !!origin && new URL(base, origin).origin === origin
);

export interface ToDeviceGzip {
  pack(body: string): Promise<Uint8Array | null>;
  refusedBy(response: Pick<Response, 'status'>): boolean;
}

export const createToDeviceGzip = (sameOrigin: () => boolean = sameOriginApi): ToDeviceGzip => {
  let refused = false;
  return {
    async pack(body) {
      if (refused || body.length < GZIP_MIN_BYTES || typeof CompressionStream !== 'function' || !sameOrigin()) return null;
      return gzipText(body);
    },
    refusedBy(response) {
      if (response.status !== 415) return false;
      refused = true;
      return true;
    },
  };
};
