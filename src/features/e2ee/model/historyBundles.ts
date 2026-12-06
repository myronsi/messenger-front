import type { CryptoRuntime } from './cryptoRuntime';
import { flushKeys, matrixRoom, matrixUser, serverNameOf } from './encryptedChats';
import type { KeyApi } from './keyApi';
import { sendKeyRequests } from './sendKeyRequests';

type Runtime = Pick<CryptoRuntime, 'use'>;
type Send = KeyApi['send'];

export const MAX_BUNDLE_BYTES = 100 * 1024 * 1024;
export const PROGRESS_FROM_BYTES = 5 * 1024 * 1024;
export const PENDING_MS = 7 * 24 * 60 * 60 * 1000;

export interface BundleTarget {
  chatId: string;
  recipientId: string;
  onProgress?: (percent: number) => void;
}

export type UploadBundle = (data: Uint8Array, target: BundleTarget) => Promise<string>;
export type DownloadBundle = (url: string) => Promise<Uint8Array>;

export type ShareResult = { kind: 'shared' } | { kind: 'empty' } | { kind: 'too_large'; size: number };
export type ReceiveResult = 'imported' | 'waiting' | 'mismatch';

export interface PendingHistory {
  chatId: string;
  inviterId: string;
  since: number;
}

const localOf = (matrixId: string) => matrixId.slice(1, matrixId.indexOf(':'));
const chatOf = (roomId: string) => roomId.slice(1, roomId.indexOf(':'));

const base64 = (bytes: Uint8Array) => {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/=+$/, '');
};

export const bundleHashMatches = async (bytes: Uint8Array, info: string) => {
  let expected: unknown;
  try {
    expected = (JSON.parse(info) as { hashes?: { sha256?: unknown } }).hashes?.sha256;
  } catch {
    return false;
  }
  if (typeof expected !== 'string') return false;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return base64(digest) === expected.replace(/=+$/, '');
};

export const shareHistory = async (
  runtime: Runtime, send: Send, upload: UploadBundle, { chatId, recipientId, onProgress }: BundleTarget,
): Promise<ShareResult> => {
  const prepared = await runtime.use(async (engine, ownUserId) => {
    const server = serverNameOf(ownUserId);
    return { server, bundle: await engine.buildKeyBundle(matrixRoom(chatId, server)) };
  });
  const { server, bundle } = prepared;
  if (!bundle) return { kind: 'empty' };
  if (bundle.data.byteLength > MAX_BUNDLE_BYTES) return { kind: 'too_large', size: bundle.data.byteLength };
  const url = await upload(bundle.data, { chatId, recipientId, onProgress: bundle.data.byteLength > PROGRESS_FROM_BYTES ? onProgress : undefined });
  await runtime.use(async (engine) => {
    const recipient = matrixUser(recipientId, server);
    await engine.trackUsers([recipient]);
    await flushKeys(engine, send);
    const claim = await engine.missingSessions([recipient]);
    if (claim) await sendKeyRequests(engine, send, [claim]);
    await sendKeyRequests(engine, send, await engine.shareKeyBundle(recipient, matrixRoom(chatId, server), url, bundle.info));
  });
  return { kind: 'shared' };
};

export const awaitHistory = (runtime: Runtime, chatId: string, inviterId: string) => runtime.use(async (engine, ownUserId) => {
  const server = serverNameOf(ownUserId);
  await engine.awaitKeyBundle(matrixRoom(chatId, server), matrixUser(inviterId, server));
});

export const receiveHistory = async (
  runtime: Runtime, send: Send, download: DownloadBundle, chatId: string, senderIds: string[],
): Promise<ReceiveResult> => {
  const found = await runtime.use(async (engine, ownUserId) => {
    const server = serverNameOf(ownUserId);
    const roomId = matrixRoom(chatId, server);
    const senders = senderIds.map((id) => matrixUser(id, server));
    await engine.trackUsers(senders);
    await flushKeys(engine, send);
    for (const sender of senders) {
      const received = await engine.receivedKeyBundle(roomId, sender);
      if (received) return { ...received, roomId, sender };
    }
    return null;
  });
  if (!found) return 'waiting';
  const bytes = await download(found.url);
  if (!await bundleHashMatches(bytes, found.info)) return 'mismatch';
  const imported = await runtime.use(async (engine) => {
    if (!await engine.importKeyBundle(found.roomId, found.sender, bytes)) return false;
    await engine.forgetKeyBundle(found.roomId);
    return true;
  });
  return imported ? 'imported' : 'waiting';
};

export const pendingHistory = (runtime: Runtime, now: number) => runtime.use(async (engine) => {
  const live: PendingHistory[] = [];
  for (const pending of await engine.pendingKeyBundles()) {
    if (now - pending.since > PENDING_MS) await engine.forgetKeyBundle(pending.roomId);
    else live.push({ chatId: chatOf(pending.roomId), inviterId: localOf(pending.inviterId), since: pending.since });
  }
  return live;
});

export const forgetHistory = (runtime: Runtime, chatId: string) => runtime.use(async (engine, ownUserId) => {
  await engine.forgetKeyBundle(matrixRoom(chatId, serverNameOf(ownUserId)));
});
