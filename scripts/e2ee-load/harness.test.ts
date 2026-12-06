import { describe, expect, it } from 'vitest';
import { devicesIn, mergeClaims, splitClaim, type CallRecord } from './api';
import { allowedApi, loadConfig } from './config';
import { markdown, percentile, sendNumbers, verdict, type RunSummary, type SendTimes } from './stats';

const seed = JSON.stringify({ encrypted_group_id: '42', senders: [{ id: '1', username: 'e2eload_s000' }, { id: '2', username: 'e2eload_s001' }, { id: '3', username: 'e2eload_s002' }] });
const files: Record<string, string> = { '/seed.json': seed, '/password': 'a long generated password\n' };
const read = (path: string) => files[path];
const env = { E2EE_LOAD_API: 'https://staging.messenger.viserix.com/api/v2/', E2EE_LOAD_SEED: '/seed.json', LOADTEST_PASSWORD_FILE: '/password' };

const call = (over: Partial<CallRecord>): CallRecord => ({
  sender: 'e2eload_s000', phase: 'after leave', kind: 'to-device', status: 200, at: 0, ms: 100, bytesUp: 2048, bytesDown: 2, devices: 0, retries: 0, ...over,
});

const times = (over: Partial<SendTimes> = {}): SendTimes => ({
  sender: 'e2eload_s000', sessionId: 's2', rotated: true, memberIdsMs: 20, sealMs: 900, messageMs: 80, totalMs: 1_000, decryptMs: 400, ...over,
});

describe('e2ee load harness', () => {
  it('runs only against a local stack or a staging host', () => {
    expect(allowedApi('http://127.0.0.1:8080/api/v2')).toBe(true);
    expect(allowedApi('http://messenger.localhost/api/v2')).toBe(true);
    expect(allowedApi('https://staging.messenger.viserix.com/api/v2')).toBe(true);
    expect(allowedApi('https://messenger.viserix.com/api/v2')).toBe(false);
    expect(allowedApi('http://staging.messenger.viserix.com/api/v2')).toBe(false);
    expect(allowedApi('https://staging-like.example.com/api/v2')).toBe(false);
  });

  it('reads the seed file and the password file', () => {
    const config = loadConfig({ ...env, E2EE_LOAD_SENDERS: '2' }, read);
    expect(config).toMatchObject({
      api: 'https://staging.messenger.viserix.com/api/v2', password: 'a long generated password', groupId: '42', spreadMs: 6_000, label: 'run',
    });
    expect(config.senders.map((sender) => sender.username)).toEqual(['e2eload_s000', 'e2eload_s001']);
  });

  it('refuses production, a short password and too many senders', () => {
    expect(() => loadConfig({ ...env, E2EE_LOAD_API: 'https://messenger.viserix.com/api/v2' }, read)).toThrow(/staging/);
    expect(() => loadConfig({ ...env, LOADTEST_PASSWORD_FILE: undefined, LOADTEST_PASSWORD: 'short' }, read)).toThrow(/16 characters/);
    expect(() => loadConfig({ ...env, E2EE_LOAD_SENDERS: '4' }, read)).toThrow(/between 2 and 3/);
    expect(() => loadConfig({ ...env, E2EE_LOAD_SENDERS: '1' }, read)).toThrow(/between 2 and 3/);
  });

  it('counts the devices of a to-device request and of a claim', () => {
    expect(devicesIn('to-device', JSON.stringify({ messages: { '@a:s': { D1: {}, D2: {} }, '@b:s': { D3: {} } } }))).toBe(3);
    expect(devicesIn('keys-claim', JSON.stringify({ one_time_keys: { '@a:s': { D1: 'signed_curve25519' } } }))).toBe(1);
    expect(devicesIn('keys-query', '{}')).toBe(0);
  });

  it('splits a claim over the server limit and merges the answers', () => {
    const body = JSON.stringify({ timeout: 10_000, one_time_keys: { '@a:s': { D1: 'x', D2: 'x', D3: 'x' }, '@b:s': { D4: 'x' } } });
    const parts = splitClaim(body, 2).map((part) => JSON.parse(part) as { timeout: number; one_time_keys: Record<string, Record<string, string>> });
    expect(parts.map((part) => part.one_time_keys)).toEqual([{ '@a:s': { D1: 'x', D2: 'x' } }, { '@a:s': { D3: 'x' }, '@b:s': { D4: 'x' } }]);
    expect(parts.every((part) => part.timeout === 10_000)).toBe(true);
    const merged = JSON.parse(mergeClaims([
      JSON.stringify({ one_time_keys: { '@a:s': { D1: { k: 1 } } }, failures: {} }),
      JSON.stringify({ one_time_keys: { '@a:s': { D3: { k: 3 } }, '@b:s': { D4: { k: 4 } } }, failures: { other: {} } }),
    ])) as unknown;
    expect(merged).toEqual({ one_time_keys: { '@a:s': { D1: { k: 1 }, D3: { k: 3 } }, '@b:s': { D4: { k: 4 } } }, failures: { other: {} } });
  });

  it('adds up one send from its own calls only', () => {
    const numbers = sendNumbers(times(), [
      call({ devices: 250, ms: 120 }),
      call({ devices: 10, ms: 80, retries: 1 }),
      call({ kind: 'keys-claim', ms: 50 }),
      call({ kind: 'sync', ms: 500 }),
      call({ sender: 'e2eload_s001', devices: 99 }),
    ]);
    expect(numbers).toMatchObject({ devices: 260, toDeviceRequests: 2, toDeviceBytes: 4096, claims: 1, networkMs: 250, cryptoMs: 650, retries: 1 });
  });

  it('judges the client side of H4', () => {
    expect(percentile([5, 1, 4, 2, 3], 50)).toBe(3);
    expect(percentile([], 95)).toBeNull();
    const row = sendNumbers(times(), [call({ devices: 250, ms: 120 })]);
    const summary: RunSummary = {
      label: 'run1', host: 'staging', startedAt: 'now', members: 1_000, removed: '9', removeMs: 30, setupMs: 9_000, first: [row], afterLeave: [row],
    };
    expect(verdict(summary)).toMatchObject({ sharePass: true, toDevicePass: true, allDecrypted: true, allRotated: true });
    const slow = { ...summary, afterLeave: [sendNumbers(times({ totalMs: 2_500, decryptMs: null, rotated: false }), [call({ ms: 400 })])] };
    expect(verdict(slow)).toMatchObject({ sharePass: false, toDevicePass: false, allDecrypted: false, allRotated: false });
    expect(markdown(slow)).toContain('**FAIL**');
  });
});
