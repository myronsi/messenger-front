import { EncryptionSettings, initAsync, type OlmMachine } from '@matrix-org/matrix-sdk-crypto-wasm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRoomCrypto } from './roomCrypto';

const settingsOf = (machine: { shareRoomKey: ReturnType<typeof vi.fn> }, call: number) => machine.shareRoomKey.mock.calls[call][2] as EncryptionSettings;

describe('room key rotation during an import', () => {
  beforeAll(async () => {
    await initAsync();
  });

  it('uses the rotation it is given and the default without one', async () => {
    const machine = { shareRoomKey: vi.fn(async () => []) };
    const crypto = createRoomCrypto(machine as unknown as OlmMachine);
    const defaults = new EncryptionSettings().rotationPeriodMessages;

    await crypto.shareRoomKey('!42:messenger', ['@anna:messenger'], 50_001);
    await crypto.shareRoomKey('!43:messenger', ['@anna:messenger']);
    await crypto.shareRoomKey('!42:messenger', ['@anna:messenger'], 0);

    expect(settingsOf(machine, 0).rotationPeriodMessages).toBe(50_001n);
    expect(settingsOf(machine, 1).rotationPeriodMessages).toBe(defaults);
    expect(settingsOf(machine, 2).rotationPeriodMessages).toBe(defaults);
  });
});
