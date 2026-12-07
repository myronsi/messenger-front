import { describe, expect, it, vi } from 'vitest';
import { MAX_RATE_WAIT_S, withRateRetry } from './keyApi';

vi.mock('@/shared/api/client', () => ({ apiClient: {} }));

const result = (status: number, retryAfter?: string) => ({
  response: new Response('{}', { status, headers: retryAfter ? { 'Retry-After': retryAfter } : {} }),
});

describe('key requests under the rate limit', () => {
  it('waits for Retry-After after a 429 and sends the same request again', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(result(429, '3'))
      .mockResolvedValueOnce(result(429))
      .mockResolvedValueOnce(result(200));
    const wait = vi.fn(async () => undefined);

    await expect(withRateRetry(request, wait)).resolves.toMatchObject({ response: { status: 200 } });
    expect(wait.mock.calls).toEqual([[3], [1]]);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('gives up after five retries', async () => {
    const request = vi.fn(async () => result(429, '1'));
    const wait = vi.fn(async () => undefined);

    await expect(withRateRetry(request, wait)).resolves.toMatchObject({ response: { status: 429 } });
    expect(request).toHaveBeenCalledTimes(6);
  });

  it('waits at most 30 seconds in all for one call, so a long Retry-After cannot hold the crypto runtime for minutes', async () => {
    const request = vi.fn(async () => result(429, '600'));
    const wait = vi.fn(async () => undefined);

    await expect(withRateRetry(request, wait)).resolves.toMatchObject({ response: { status: 429 } });
    expect(wait.mock.calls.flat().reduce((total: number, seconds) => total + Number(seconds), 0)).toBe(MAX_RATE_WAIT_S);
    expect(request).toHaveBeenCalledTimes(2);
  });
});
