import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { fileContent } from '@/shared/e2eeMedia/content';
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
