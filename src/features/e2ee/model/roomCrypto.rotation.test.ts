import { EncryptionSettings, initAsync, type OlmMachine } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRoomCrypto, setChatRotation } from './roomCrypto';

const settingsOf = (machine: { shareRoomKey: ReturnType<typeof vi.fn> }, call: number) => machine.shareRoomKey.mock.calls[call][2] as EncryptionSettings;

describe('room key rotation during an import', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(() => setChatRotation('42', null));

  it('shares one key for the whole import in that chat only, and returns to the default afterwards', async () => {
    const machine = { shareRoomKey: vi.fn(async () => []) };
    const crypto = createRoomCrypto(machine as unknown as OlmMachine);
    const defaults = new EncryptionSettings().rotationPeriodMessages;

    setChatRotation('42', 50_001);
    await crypto.shareRoomKey('!42:messenger', ['@anna:messenger']);
    await crypto.shareRoomKey('!43:messenger', ['@anna:messenger']);
    setChatRotation('42', null);
    await crypto.shareRoomKey('!42:messenger', ['@anna:messenger']);

    expect(settingsOf(machine, 0).rotationPeriodMessages).toBe(50_001n);
    expect(settingsOf(machine, 1).rotationPeriodMessages).toBe(defaults);
    expect(settingsOf(machine, 2).rotationPeriodMessages).toBe(defaults);
  });
});
