import { describe, expect, it, vi } from 'vitest';
import type { SessionModule } from './runtimeLoader';
import { BATCHES_IN_FLIGHT, createTextProvider, READ_BATCH } from './textProvider';

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' };

const fakeSession = () => {
  const engine = {
    trackUsers: vi.fn(async (_users: string[]) => undefined),
    outgoing: vi.fn(async () => []),
    decrypt: vi.fn(async () => ({ kind: 'waiting' as const })),
    status: vi.fn(async () => ({ crossSigning: true, backupVersion: null })),
  };
  const runtime = {
    getState: () => ({ status: 'ready', userId: '@anna:messenger' }),
    use: vi.fn(async (task: (current: typeof engine, userId: string) => Promise<unknown>) => task(engine, '@anna:messenger')),
    sessionKey: () => ({}),
  };
  return { engine, runtime, load: async () => ({ runtime }) as unknown as SessionModule };
};

describe('reading a page of encrypted messages (L24)', () => {
  it('decrypts the messages of one page with one engine call and one key flush', async () => {
    const { engine, runtime, load } = fakeSession();
    const provider = createTextProvider(load, { send: vi.fn(), getBackupKeys: vi.fn() });

    const results = await Promise.all(Array.from({ length: READ_BATCH }, (_, index) => provider.read({
      chatId: '7', senderId: String(index % 7), messageId: String(1000 + index), sentAt: '2026-12-06T10:00:00Z', envelope,
    })));

    expect(results).toHaveLength(READ_BATCH);
    expect(results.every((result) => result.kind === 'waiting')).toBe(true);
    expect(engine.decrypt).toHaveBeenCalledTimes(READ_BATCH);
    expect(engine.trackUsers).toHaveBeenCalledTimes(1);
    expect(engine.trackUsers.mock.calls[0][0]).toHaveLength(7);
    expect(engine.outgoing).toHaveBeenCalledTimes(1);
    expect(runtime.use.mock.calls.length).toBeLessThanOrEqual(2);
    expect(engine.status).toHaveBeenCalledTimes(1);
  });

  it('starts a new batch after 50 reads', async () => {
    const { engine, load } = fakeSession();
    const provider = createTextProvider(load, { send: vi.fn(), getBackupKeys: vi.fn() });

    await Promise.all(Array.from({ length: READ_BATCH + 1 }, (_, index) => provider.read({
      chatId: '7', senderId: '1', messageId: String(index), sentAt: '', envelope,
    })));

    expect(engine.trackUsers).toHaveBeenCalledTimes(2);
  });

  it('keeps at most two batches in the engine queue, so a send after a key change does not wait behind thousands of reads (L57)', async () => {
    const { engine, runtime, load } = fakeSession();
    engine.decrypt.mockImplementation(async () => ({ kind: 'failed' }) as never);
    let running = 0;
    let most = 0;
    const runTask = runtime.use.getMockImplementation()!;
    runtime.use.mockImplementation(async (task) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      try {
        return await runTask(task);
      } finally {
        running -= 1;
      }
    });
    const provider = createTextProvider(load, { send: vi.fn(), getBackupKeys: vi.fn() });

    const results = await Promise.all(Array.from({ length: 2000 }, (_, index) => provider.read({
      chatId: '7', senderId: '1', messageId: String(index), sentAt: '', envelope,
    })));

    expect(results.every((result) => result.kind === 'failed')).toBe(true);
    expect(engine.trackUsers).toHaveBeenCalledTimes(2000 / READ_BATCH);
    expect(most).toBe(BATCHES_IN_FLIGHT);
  });
});
