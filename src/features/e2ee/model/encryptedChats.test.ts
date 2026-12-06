import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { albumContent, fileContent, imageContent } from '@/shared/e2eeMedia/content';
import type { EncryptedFile } from '@/shared/e2eeMedia/encryptedFile';
import { canonicalJson } from '@/shared/lib/canonicalJson';
import { decryptFile, encryptFile } from '@/shared/e2eeMedia/encryptedFile';
import { parseMediaContent } from '@/shared/e2eeMedia/parseContent';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, otherSession, runtimes, sessionId, userId } from '../test/setupDevice';
import { decryptEnvelope, encryptText, matrixRoom, MEGOLM, restoreRoomKeys, type Envelope, type ReadResult } from './encryptedChats';
import { frankingCommitment } from './franking';
import { protectHistory } from './setup';
import { restoreStoredSecrets } from './storedSecrets';

const anna = userId.slice(1, userId.indexOf(':'));
const benId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const ben = benId.slice(1, benId.indexOf(':'));
const benSession = 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21';
const chatId = '5f0c9a2e-7b3d-4e1f-a6c8-9d2b4e6f8a13';

type Device = Awaited<ReturnType<typeof device>>;

const synced = async (reader: Device) => {
  const changed = vi.fn();
  const stop = reader.runtime.subscribeKeys(changed);
  reader.runtime.requestSync();
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  stop();
};

const ready = async (server: FakeKeyServer, deviceId: string, owner: string) => {
  const created = await device(server, deviceId, owner);
  const recoveryKey = createRecoveryKey();
  await protectHistory({ runtime: created.runtime, api: created.api, reauth: async () => { server.reauth(deviceId); } }, recoveryKey);
  await synced(created);
  return { ...created, recoveryKey };
};

const read = (reader: Device, senderId: string, messageId: string, envelope: Envelope) => decryptEnvelope(reader.runtime, reader.api.send, {
  chatId, senderId, messageId, sentAt: '2026-12-05T10:00:00Z', envelope,
});

const readSoon = async (reader: Device, senderId: string, messageId: string, envelope: Envelope) => {
  let result: Awaited<ReturnType<typeof read>> = { kind: 'waiting' };
  await vi.waitFor(async () => {
    reader.runtime.requestSync();
    result = await read(reader, senderId, messageId, envelope);
    expect(result.kind).toBe('text');
  });
  return result;
};

describe('encrypted direct chats', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });

  it('encrypts text that the other member decrypts, and keeps the server blind', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await ready(server, sessionId, userId);
    const benDevice = await ready(server, benSession, benId);

    const sealed = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben], { body: 'hello Ben' });
    const { envelope, frankingKey } = sealed;

    expect(envelope).toMatchObject({ algorithm: MEGOLM, device_id: sessionId });
    expect(JSON.stringify(envelope)).not.toContain('hello Ben');
    expect(server.calls.some((call) => call.kind === 'to-device' && call.body.includes('hello Ben'))).toBe(false);
    expect(JSON.stringify(envelope)).not.toContain(frankingKey);
    expect(sealed.frankingCommitment).toBe(await frankingCommitment(frankingKey, 'hello Ben'));
    await expect(readSoon(benDevice, anna, 'm1', envelope)).resolves.toEqual({ kind: 'text', text: 'hello Ben', confirmed: true, frankingKey, frankingCommitment: sealed.frankingCommitment });
    await expect(read(annaDevice, anna, 'm1', envelope)).resolves.toEqual({ kind: 'text', text: 'hello Ben', confirmed: true, frankingKey, frankingCommitment: sealed.frankingCommitment });
  });

  it('sends a file whose key only the other member reads, and that member opens the file', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await ready(server, sessionId, userId);
    const benDevice = await ready(server, benSession, benId);
    const plain = new TextEncoder().encode('the contract, page 1');
    const { ciphertext, info } = await encryptFile(new Blob([plain]));
    const content = fileContent({ file: { url: 'att-1', ...info }, name: 'contract.pdf', mimetype: 'application/pdf', size: plain.length }, 'signed');

    const sealed = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben], { body: content.body, content: { ...content } });
    const { envelope, frankingCommitment: commitment } = sealed;

    expect(JSON.stringify(envelope)).not.toContain(info.key.k);
    expect(server.calls.some((call) => call.body.includes(info.key.k) || call.body.includes('contract.pdf'))).toBe(false);
    const result = (await readSoon(benDevice, anna, 'm2', envelope)) as ReadResult;
    expect(result).toMatchObject({ kind: 'text', text: 'signed', confirmed: true });
    expect(result).toMatchObject({ frankingCommitment: commitment });
    const received = result.kind === 'text' ? parseMediaContent(result.content, [{ id: 'att-1', kind: 'file', part: null }]) : null;
    expect(received).toEqual(content);
    const opened = await decryptFile(ciphertext, (received as typeof content).file, 'application/pdf');
    expect(Array.from(new Uint8Array(await opened.arrayBuffer()))).toEqual(Array.from(plain));
  });

  it('sends an album of ten photos in one envelope under 24 KiB, committed in canonical JSON, and a long caption does not fit', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await ready(server, sessionId, userId);
    const benDevice = await ready(server, benSession, benId);
    const base64 = (size: number) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(size)))).replace(/=+$/, '');
    const file = (url: string): EncryptedFile => ({
      url, key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: base64(32).replace(/\+/g, '-').replace(/\//g, '_') },
      iv: `${base64(8)}AAAAAAAAAAA`, hashes: { sha256: base64(32) }, v: 'v2',
    });
    const id = (n: number, part: number) => `730122499351244${String(n * 3 + part).padStart(4, '0')}`;
    const items = Array.from({ length: 10 }, (_, n) => imageContent({
      file: file(id(n, 0)), name: `IMG_20261205_14300${n}.webp`, mimetype: 'image/webp', size: 1_500_000 + n, w: 2560, h: 1920,
      thumbnail: { file: file(id(n, 1)), info: { mimetype: 'image/webp', size: 41_000, w: 480, h: 360 } },
      display: { file: file(id(n, 2)), info: { mimetype: 'image/webp', size: 310_000, w: 1600, h: 1200 } },
      thumbhash: '1QcSHQRnh493V4dIh4eXh1h4kJUI',
    }));
    const album = albumContent(items, 'Отпуск 2026');
    const declared = items.flatMap((_, n) => [
      { id: id(n, 0), kind: 'image' as const, part: null }, { id: id(n, 1), kind: 'image' as const, part: 'thumbnail' as const },
      { id: id(n, 2), kind: 'image' as const, part: 'display' as const },
    ]);

    const sealed = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben], { body: album.body, content: { ...album } });
    expect(sealed.envelope.ciphertext.length).toBeLessThanOrEqual(24 * 1024);
    expect(sealed.frankingCommitment).toBe(await frankingCommitment(sealed.frankingKey, canonicalJson(album)));
    const result = (await readSoon(benDevice, anna, 'm3', sealed.envelope)) as ReadResult;
    expect(result).toMatchObject({ kind: 'text', text: 'Отпуск 2026', frankingCommitment: sealed.frankingCommitment });
    expect(result.kind === 'text' ? parseMediaContent(result.content, declared) : null).toEqual(album);

    const long = albumContent(items, 'Привет, мир! '.repeat(315));
    expect(long.body.length).toBeLessThanOrEqual(4096);
    const tooLong = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben], { body: long.body, content: { ...long } });
    expect(tooLong.envelope.ciphertext.length).toBeGreaterThan(24 * 1024);
  });

  it('refuses an envelope that the server claims another member sent', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await ready(server, sessionId, userId);
    const benDevice = await ready(server, benSession, benId);
    const { envelope } = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben], { body: 'from Anna' });
    await readSoon(benDevice, anna, 'm1', envelope);

    await expect(read(benDevice, ben, 'm1', envelope)).resolves.not.toMatchObject({ kind: 'text' });
  });

  it('waits for a key it does not have, and reads it after the key arrives', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await ready(server, sessionId, userId);
    const benDevice = await ready(server, benSession, benId);
    const { envelope } = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben], { body: 'later' });

    await expect(read(benDevice, anna, 'm1', envelope)).resolves.toEqual({ kind: 'waiting' });
    const changed = vi.fn();
    benDevice.runtime.subscribeKeys(changed);
    benDevice.runtime.requestSync();
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    await expect(read(benDevice, anna, 'm1', envelope)).resolves.toMatchObject({ kind: 'text', text: 'later', confirmed: true });
  });

  it('backs up every room key, so a new device of the sender reads the history with the recovery key', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await ready(server, sessionId, userId);
    await ready(server, benSession, benId);
    const { envelope } = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben], { body: 'kept in the backup' });
    const version = server.backups.get(userId)!.version;
    await vi.waitFor(() => expect(Object.keys(server.backupKeys(userId, version).rooms)).toEqual([matrixRoom(chatId, 'messenger')]));

    const newDevice = await device(server, otherSession, userId);
    await expect(read(newDevice, anna, 'm1', envelope)).resolves.toEqual({ kind: 'waiting' });
    await restoreStoredSecrets(newDevice, annaDevice.recoveryKey, null, 'pending-key-id');
    await expect(restoreRoomKeys(newDevice.runtime, newDevice.api, version)).resolves.toBe(1);

    await expect(read(newDevice, anna, 'm1', envelope)).resolves.toMatchObject({ kind: 'text', text: 'kept in the backup', confirmed: false });
  });

  it('backs up the keys a member receives from the other member', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await ready(server, sessionId, userId);
    const benDevice = await ready(server, benSession, benId);
    const { envelope } = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben], { body: 'for Ben' });
    await readSoon(benDevice, anna, 'm1', envelope);
    const version = server.backups.get(benId)!.version;

    await vi.waitFor(() => expect(Object.keys(server.backupKeys(benId, version).rooms)).toEqual([matrixRoom(chatId, 'messenger')]));
  });
});
