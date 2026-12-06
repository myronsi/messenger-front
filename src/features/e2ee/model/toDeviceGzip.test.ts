import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeyCall } from './keyRequests';
import { createToDeviceGzip, GZIP_MIN_BYTES, sameOriginApi } from './toDeviceGzip';

const h = vi.hoisted(() => ({ put: vi.fn() }));

vi.mock('@/shared/api/client', () => ({ apiClient: { PUT: h.put } }));

const gunzip = async (data: Uint8Array) => new Response(
  new Response(data as Uint8Array<ArrayBuffer>).body!.pipeThrough(new DecompressionStream('gzip')),
).text();

const bigBody = () => JSON.stringify({ messages: { '@ben:messenger': { D1: { ciphertext: 'x'.repeat(GZIP_MIN_BYTES * 4) } } } });

const call = (body = bigBody()): Extract<KeyCall, { kind: 'to-device' }> => ({ kind: 'to-device', eventType: 'm.room.encrypted', txnId: 't1', body });

const answer = (status: number) => ({ data: {}, response: new Response('{}', { status }) });

describe('gzip for to-device requests', () => {
  beforeEach(() => {
    h.put.mockReset();
  });

  it('packs a large body as gzip that inflates to the same JSON, and leaves small bodies alone', async () => {
    const gzip = createToDeviceGzip(() => true);
    const body = bigBody();

    const packed = await gzip.pack(body);

    expect(packed).toBeInstanceOf(Uint8Array);
    expect(packed!.length).toBeLessThan(body.length / 10);
    expect(await gunzip(packed!)).toBe(body);
    await expect(gzip.pack('{"messages":{}}')).resolves.toBeNull();
  });

  it('packs nothing for an API on another origin, where the Content-Encoding header would need a preflight', async () => {
    await expect(createToDeviceGzip(() => false).pack(bigBody())).resolves.toBeNull();
    expect(sameOriginApi('/api/v2', 'https://chat.test')).toBe(true);
    expect(sameOriginApi('https://chat.test/api/v2', 'https://chat.test')).toBe(true);
    expect(sameOriginApi('https://api.chat.test/api/v2', 'https://chat.test')).toBe(false);
    expect(sameOriginApi('/api/v2', '')).toBe(false);
  });

  it('stops packing for the rest of the session once the server answers 415', async () => {
    const gzip = createToDeviceGzip(() => true);

    expect(gzip.refusedBy(new Response(null, { status: 200 }))).toBe(false);
    await expect(gzip.pack(bigBody())).resolves.not.toBeNull();
    expect(gzip.refusedBy(new Response(null, { status: 415 }))).toBe(true);
    await expect(gzip.pack(bigBody())).resolves.toBeNull();
  });

  it('sends the packed body with Content-Encoding gzip, and after a 415 sends it again plain and keeps sending plain', async () => {
    const { sendToDevice } = await import('./keyApi');
    const gzip = createToDeviceGzip(() => true);
    h.put.mockResolvedValueOnce(answer(200)).mockResolvedValueOnce(answer(415)).mockResolvedValue(answer(200));

    await sendToDevice(call(), gzip);
    const [path, first] = h.put.mock.calls[0];
    expect(path).toBe('/e2ee/to-device/{event_type}/{txn_id}');
    expect(first).toMatchObject({ params: { path: { event_type: 'm.room.encrypted', txn_id: 't1' } }, headers: { 'Content-Encoding': 'gzip' } });
    expect(await gunzip(first.bodySerializer())).toBe(call().body);

    const refused = await sendToDevice(call(), gzip);
    expect(refused.response.status).toBe(200);
    expect(h.put).toHaveBeenCalledTimes(3);
    expect(h.put.mock.calls[2][1]).not.toHaveProperty('headers');
    expect(h.put.mock.calls[2][1]).not.toHaveProperty('bodySerializer');

    await sendToDevice(call(), gzip);
    expect(h.put).toHaveBeenCalledTimes(4);
    expect(h.put.mock.calls[3][1]).not.toHaveProperty('headers');
  });
});
