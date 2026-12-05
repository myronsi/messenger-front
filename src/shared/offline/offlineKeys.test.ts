import { describe, expect, it, vi } from 'vitest';
import { deriveOfflineKeys } from './cipher';
import { memoryBackend } from './memoryBackend';
import { createOfflineDb } from './offlineDb';
import { openOfflineKeys } from './offlineKeys';

const serverKey = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';

describe('offline database keys', () => {
  it('makes the key on the device with E2EE and never asks the server', async () => {
    const store = memoryBackend();
    const fetchServerKeys = vi.fn(() => deriveOfflineKeys(serverKey));

    const first = await openOfflineKeys(store, 'device', fetchServerKeys);
    const again = await openOfflineKeys(store, 'device', fetchServerKeys);

    expect(fetchServerKeys).not.toHaveBeenCalled();
    expect(first).toMatchObject({ fresh: true, replaced: false });
    expect(again).toEqual({ keys: first.keys, fresh: false, replaced: false });
    expect(first.keys.data.extractable).toBe(false);
  });

  it('replaces a key the server made, so data sealed under it can be dropped', async () => {
    const store = memoryBackend();
    const server = await openOfflineKeys(store, 'server', () => deriveOfflineKeys(serverKey));
    await createOfflineDb(store, server.keys).storeMessages('1', [{ id: '1', content: 'cached', sender: 'alice' }]);

    const device = await openOfflineKeys(store, 'device', () => deriveOfflineKeys(serverKey));

    expect(device).toMatchObject({ fresh: true, replaced: true });
    expect(device.keys).not.toBe(server.keys);
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, device.keys.data, new Uint8Array(4)));
    await expect(crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, server.keys.data, sealed)).rejects.toThrow();
  });

  it('keeps using the server key without E2EE', async () => {
    const store = memoryBackend();
    const fetchServerKeys = vi.fn(() => deriveOfflineKeys(serverKey));
    await openOfflineKeys(store, 'server', fetchServerKeys);
    await openOfflineKeys(store, 'server', fetchServerKeys);
    expect(fetchServerKeys).toHaveBeenCalledTimes(1);
  });
});
