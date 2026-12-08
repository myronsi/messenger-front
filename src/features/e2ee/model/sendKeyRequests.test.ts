import { describe, expect, it, vi } from 'vitest';
import type { CryptoEngine } from './engine';
import type { KeyCall, KeyRequest } from './keyRequests';
import { sendKeyRequests } from './sendKeyRequests';

const toDevice = (eventType: string, txnId: string): KeyRequest => ({
  id: txnId, type: 1, call: { kind: 'to-device', eventType, txnId, body: '{"messages":{}}' },
});

const gate = () => {
  const started: string[] = [];
  const waiting = new Map<string, () => void>();
  const send = vi.fn((call: KeyCall) => new Promise<string>((resolve) => {
    const name = call.kind === 'to-device' ? call.txnId : call.kind;
    started.push(name);
    waiting.set(name, () => resolve(`{"for":"${name}"}`));
  }));
  const release = (name: string) => waiting.get(name)?.();
  return { send, started, release };
};

describe('sending key requests', () => {
  it('sends a run of secret requests at once and everything else one after another', async () => {
    const { send, started, release } = gate();
    const engine = { markSent: vi.fn(async () => undefined) } as unknown as CryptoEngine;
    const requests = [
      toDevice('m.secret.request', 'r1'), toDevice('m.secret.request', 'r2'), toDevice('m.secret.request', 'r3'),
      toDevice('m.room.encrypted', 'e1'), toDevice('m.room.encrypted', 'e2'),
    ];

    const done = sendKeyRequests(engine, send, requests);
    await vi.waitFor(() => expect(started).toEqual(['r1', 'r2', 'r3']));
    ['r1', 'r2', 'r3'].forEach(release);
    await vi.waitFor(() => expect(started).toEqual(['r1', 'r2', 'r3', 'e1']));
    release('e1');
    await vi.waitFor(() => expect(started).toEqual(['r1', 'r2', 'r3', 'e1', 'e2']));
    release('e2');
    await done;

    expect(vi.mocked(engine.markSent).mock.calls.map(([id]) => id)).toEqual(['r1', 'r2', 'r3', 'e1', 'e2']);
  });

  it('marks the requests that went out and reports a failed one', async () => {
    const engine = { markSent: vi.fn(async () => undefined) } as unknown as CryptoEngine;
    const send = vi.fn(async (call: KeyCall) => {
      if (call.kind === 'to-device' && call.txnId === 'r2') throw new Error('offline');
      return '{}';
    });

    await expect(sendKeyRequests(engine, send, [toDevice('m.secret.request', 'r1'), toDevice('m.secret.request', 'r2'), toDevice('m.room.encrypted', 'e1')]))
      .rejects.toThrow('offline');

    expect(vi.mocked(engine.markSent).mock.calls.map(([id]) => id)).toEqual(['r1']);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
