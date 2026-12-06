import { describe, expect, it, vi } from 'vitest';
import type { CryptoEngine } from './engine';
import type { KeyCall, KeyRequest } from './keyRequests';
import { sendRoomKeyShares, SHARE_PARALLEL, withoutMessageIds } from './roomKeyShares';

const share = (index: number): KeyRequest => ({
  id: `r${index}`,
  type: 1,
  call: {
    kind: 'to-device',
    eventType: 'm.room.encrypted',
    txnId: `t${index}`,
    body: JSON.stringify({ messages: { '@ben:messenger': { [`D${index}`]: { algorithm: 'olm', ciphertext: { k: { type: 1, body: 'x' } }, 'org.matrix.msgid': `m${index}` } } } }),
  },
});

const engineMarks = () => {
  const markSent = vi.fn<CryptoEngine['markSent']>(async () => undefined);
  return { engine: { markSent } as unknown as CryptoEngine, markSent };
};

const gate = () => {
  let release = () => undefined as void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  let inFlight = 0;
  let most = 0;
  const send = vi.fn(async (call: KeyCall) => {
    inFlight += 1;
    most = Math.max(most, inFlight);
    await released;
    inFlight -= 1;
    return `ok ${call.kind === 'to-device' ? call.txnId : ''}`;
  });
  return { send, release: () => release(), most: () => most };
};

describe('room key shares', () => {
  it('sends up to six requests at once and marks each one with its own answer', async () => {
    const { engine, markSent } = engineMarks();
    const { send, release, most } = gate();
    const requests = Array.from({ length: 9 }, (_, index) => share(index));

    const sending = sendRoomKeyShares(engine, send, requests);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(SHARE_PARALLEL));
    expect(markSent).not.toHaveBeenCalled();
    release();
    await sending;

    expect(most()).toBe(SHARE_PARALLEL);
    expect(send).toHaveBeenCalledTimes(9);
    expect(markSent).toHaveBeenCalledTimes(9);
    for (let index = 0; index < 9; index += 1) expect(markSent).toHaveBeenCalledWith(`r${index}`, 1, `ok t${index}`);
  });

  it('leaves out the library\'s org.matrix.msgid and keeps the rest of each device\'s message', () => {
    const call = withoutMessageIds(share(3).call);

    expect(call).toMatchObject({ kind: 'to-device', eventType: 'm.room.encrypted', txnId: 't3' });
    expect(JSON.parse((call as { body: string }).body)).toEqual({
      messages: { '@ben:messenger': { D3: { algorithm: 'olm', ciphertext: { k: { type: 1, body: 'x' } } } } },
    });
    const claim: KeyCall = { kind: 'keys-claim', body: '{"one_time_keys":{}}' };
    expect(withoutMessageIds(claim)).toBe(claim);
  });

  it('stops taking new requests after a failure, marks the ones that went through and throws the failure', async () => {
    const { engine, markSent } = engineMarks();
    const failure = new Error('500');
    const send = vi.fn(async (call: KeyCall) => {
      if (call.kind === 'to-device' && call.txnId === 't1') throw failure;
      return 'ok';
    });

    await expect(sendRoomKeyShares(engine, send, Array.from({ length: 5 }, (_, index) => share(index)), 2)).rejects.toBe(failure);

    expect(send.mock.calls.length).toBeLessThan(5);
    const marked = markSent.mock.calls.map(([id]) => id);
    expect(marked).toContain('r0');
    expect(marked).not.toContain('r1');
  });
});
