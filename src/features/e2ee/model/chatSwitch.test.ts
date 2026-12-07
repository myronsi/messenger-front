import { afterEach, describe, expect, it, vi } from 'vitest';
import { isE2eeOnboardingStopped, setE2eeOnboarding } from '@/shared/lib/e2eeOnboarding';
import { problem } from '../test/fakeKeyServer';
import { NOT_READY_RETRY_MS, resetSwitchBackoff, switchDirectChat, SwitchRateLimited, type SwitchDeps } from './chatSwitch';

const deps = (status: string, protection: { crossSigning: boolean; backup: boolean }, encryptChat: SwitchDeps['encryptChat']): SwitchDeps => ({
  runtime: {
    getState: () => ({ status, userId: '@anna:messenger' }) as ReturnType<SwitchDeps['runtime']['getState']>,
    use: (async (task: (engine: unknown, userId: string) => Promise<unknown>) => task({
      status: async () => ({ crossSigning: protection.crossSigning, backupVersion: protection.backup ? '1' : null }),
    }, '@anna:messenger')) as SwitchDeps['runtime']['use'],
  },
  api: {
    getAccountData: async () => ({ key: 'id' }),
    getBackup: async () => (protection.backup ? { version: '1', algorithm: 'a', auth_data: {}, count: 0, etag: '0' } : null),
  },
  encryptChat,
});

describe('switching a direct chat', () => {
  afterEach(() => { resetSwitchBackoff(); setE2eeOnboarding('open'); });

  it('asks the server once this device has finished setup', async () => {
    const encryptChat = vi.fn(async () => '2026-12-05T10:00:00Z');

    await expect(switchDirectChat(deps('ready', { crossSigning: true, backup: true }, encryptChat), 'chat-1'))
      .resolves.toEqual({ kind: 'switched', encryptedSince: '2026-12-05T10:00:00Z' });
    expect(encryptChat).toHaveBeenCalledWith('chat-1');
  });

  it('does not ask before setup is finished or while the runtime starts', async () => {
    const encryptChat = vi.fn(async () => 'never');

    await expect(switchDirectChat(deps('ready', { crossSigning: false, backup: true }, encryptChat), 'chat-1')).resolves.toEqual({ kind: 'not-ready' });
    await expect(switchDirectChat(deps('starting', { crossSigning: true, backup: true }, encryptChat), 'chat-1')).resolves.toEqual({ kind: 'not-ready' });
    expect(encryptChat).not.toHaveBeenCalled();
  });

  it('waits when the other member is not ready and stops when the server has no E2EE', async () => {
    const ready = { crossSigning: true, backup: true };
    await expect(switchDirectChat(deps('ready', ready, async () => { throw problem(409, 'e2ee_not_ready'); }), 'chat-1')).resolves.toEqual({ kind: 'not-ready' });
    await expect(switchDirectChat(deps('ready', ready, async () => { throw problem(501, 'internal_error'); }), 'chat-2')).resolves.toEqual({ kind: 'unavailable' });
    await expect(switchDirectChat(deps('ready', ready, async () => { throw problem(500, 'internal_error'); }), 'chat-3')).rejects.toBeDefined();
  });

  it('stops asking for a chat after a 409 and waits for Retry-After after a 429 (L23)', async () => {
    const ready = { crossSigning: true, backup: true };
    const refused = vi.fn(async (): Promise<string> => { throw problem(409, 'e2ee_not_ready'); });
    let clock = 1_000;
    const limited = vi.fn(async (): Promise<string> => { throw new SwitchRateLimited(30_000); });
    const now = () => clock;

    await switchDirectChat(deps('ready', ready, refused), 'chat-1');
    await switchDirectChat(deps('ready', ready, refused), 'chat-1');
    expect(refused).toHaveBeenCalledTimes(1);

    await switchDirectChat({ ...deps('ready', ready, limited), now }, 'chat-2');
    clock += 29_999;
    await switchDirectChat({ ...deps('ready', ready, limited), now }, 'chat-2');
    expect(limited).toHaveBeenCalledTimes(1);
    clock += 1;
    const switched = vi.fn(async () => '2026-12-06T10:00:00Z');
    await expect(switchDirectChat({ ...deps('ready', ready, switched), now }, 'chat-2')).resolves.toMatchObject({ kind: 'switched' });
  });

  it('asks again some minutes after a 409, so a chat switches once the other member finished setup without a reload (L99)', async () => {
    const ready = { crossSigning: true, backup: true };
    let clock = 1_000;
    const now = () => clock;
    const encryptChat = vi.fn()
      .mockRejectedValueOnce(problem(409, 'e2ee_not_ready'))
      .mockResolvedValueOnce('2026-12-08T09:00:00Z');

    await switchDirectChat({ ...deps('ready', ready, encryptChat), now }, 'chat-1');
    clock += NOT_READY_RETRY_MS - 1;
    await expect(switchDirectChat({ ...deps('ready', ready, encryptChat), now }, 'chat-1')).resolves.toEqual({ kind: 'not-ready' });
    expect(encryptChat).toHaveBeenCalledOnce();
    clock += 1;

    await expect(switchDirectChat({ ...deps('ready', ready, encryptChat), now }, 'chat-1')).resolves.toMatchObject({ kind: 'switched' });
  });

  it('switches Saved Messages on an open after the next start when the first one met e2ee_not_ready, without an error in between', async () => {
    const ready = { crossSigning: true, backup: true };
    const encryptChat = vi.fn()
      .mockRejectedValueOnce(problem(409, 'e2ee_not_ready'))
      .mockResolvedValueOnce('2026-12-06T09:00:00Z');

    await expect(switchDirectChat(deps('ready', ready, encryptChat), 'saved-1')).resolves.toEqual({ kind: 'not-ready' });
    await expect(switchDirectChat(deps('ready', ready, encryptChat), 'saved-1')).resolves.toEqual({ kind: 'not-ready' });
    expect(encryptChat).toHaveBeenCalledOnce();
    resetSwitchBackoff();
    await expect(switchDirectChat(deps('ready', ready, encryptChat), 'saved-1'))
      .resolves.toEqual({ kind: 'switched', encryptedSince: '2026-12-06T09:00:00Z' });
    expect(encryptChat).toHaveBeenCalledTimes(2);
  });

  it('does not switch while setup is paused and stops at once on 403 e2ee_onboarding_closed', async () => {
    const ready = { crossSigning: true, backup: true };
    const closed = vi.fn(async (): Promise<string> => { throw problem(403, 'e2ee_onboarding_closed'); });
    await expect(switchDirectChat(deps('ready', ready, closed), 'chat-1')).resolves.toEqual({ kind: 'not-ready' });
    expect(isE2eeOnboardingStopped()).toBe(true);
    await switchDirectChat(deps('ready', ready, closed), 'chat-2');
    expect(closed).toHaveBeenCalledTimes(1);
  });
});
