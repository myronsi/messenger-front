import { describe, expect, it, vi } from 'vitest';
import { createRecoveryKey, deriveSecretStorageKey } from '@/shared/auth/deviceRecoveryKey';
import { checkSecretStorageKey, createKeyDescription } from './secretStorage';
import { RecoveryKeyOpensNothing, unlockWithRecoveryKey, type UnlockDeps } from './unlockDevice';

const depsWithDescription = (description: object) => {
  const use = vi.fn();
  const getAccountData = vi.fn(async (type: string) => {
    if (type === 'm.secret_storage.default_key') return { key: 'k1' };
    if (type === 'm.secret_storage.key.k1') return description;
    return null;
  });
  const deps = { runtime: { use, keysChanged: vi.fn(), flushSoon: vi.fn() }, api: { getAccountData, getBackup: vi.fn(), send: vi.fn() } };
  return { deps: deps as unknown as UnlockDeps, use, getAccountData };
};

describe('checking the recovery key before an unlock (L141)', () => {
  it('refuses a recovery key that does not match the stored key description and imports nothing', async () => {
    const other = await deriveSecretStorageKey(createRecoveryKey());
    const { deps, use, getAccountData } = depsWithDescription(await createKeyDescription(other));

    await expect(unlockWithRecoveryKey(deps, createRecoveryKey())).rejects.toBeInstanceOf(RecoveryKeyOpensNothing);

    expect(use).not.toHaveBeenCalled();
    expect(getAccountData.mock.calls.map(([type]) => type)).toEqual(['m.secret_storage.default_key', 'm.secret_storage.key.k1']);
  });

  it('compares the key check byte by byte and refuses a description whose mac is not base64', async () => {
    const key = await deriveSecretStorageKey(createRecoveryKey());
    const description = await createKeyDescription(key);

    await expect(checkSecretStorageKey(key, description)).resolves.toBe(true);
    await expect(checkSecretStorageKey(key, { ...description, mac: `${description.mac}==` })).resolves.toBe(true);
    await expect(checkSecretStorageKey(key, { ...description, mac: `${description.mac.slice(0, -2)}AA` })).resolves.toBe(false);
    await expect(checkSecretStorageKey(key, { ...description, mac: '%%%' })).resolves.toBe(false);
  });
});
