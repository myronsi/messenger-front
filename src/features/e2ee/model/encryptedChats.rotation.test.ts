import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CryptoRuntime } from './cryptoRuntime';
import type { CryptoEngine } from './engine';
import { encryptText, setChatRotation } from './encryptedChats';

const ENVELOPE = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'd' };

const engineStub = () => ({
  trackUsers: vi.fn(async () => undefined),
  outgoing: vi.fn(async () => []),
  missingSessions: vi.fn(async () => null),
  shareRoomKey: vi.fn(async () => []),
  encrypt: vi.fn(async () => JSON.stringify(ENVELOPE)),
});

const runtimeOf = (engine: ReturnType<typeof engineStub>) => ({
  use: <T,>(task: (engine: CryptoEngine, userId: string) => Promise<T>) => task(engine as unknown as CryptoEngine, '@anna:messenger'),
}) as unknown as CryptoRuntime;

describe('room key rotation during an import', () => {
  afterEach(() => setChatRotation('42', null));

  it('hands the raised rotation to the engine with each share, so it reaches the worker', async () => {
    const engine = engineStub();
    const runtime = runtimeOf(engine);
    const send = vi.fn();

    setChatRotation('42', 50_000.5);
    await encryptText(runtime, send, '42', ['ben'], { body: 'one' });
    await encryptText(runtime, send, '43', ['ben'], { body: 'two' });
    setChatRotation('42', null);
    await encryptText(runtime, send, '42', ['ben'], { body: 'three' });

    expect(engine.shareRoomKey.mock.calls.map((call) => (call as unknown[])[2])).toEqual([50_001, undefined, undefined]);
  });
});
