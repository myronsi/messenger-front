import {
  CollectStrategy, DecryptionErrorCode, DecryptionSettings, EncryptionSettings, HistoryVisibility, RoomId, ShieldStateCode, TrustRequirement, UserId,
} from '@matrix-org/matrix-sdk-crypto-wasm';
import type { OlmMachine } from '@matrix-org/matrix-sdk-crypto-wasm';
import { toKeyRequest, type KeyRequest, type OutgoingKeyRequest } from './keyRequests';

export const ROOM_MESSAGE = 'm.room.message';

export interface EncryptedEvent {
  sender: string;
  eventId: string;
  sentAt: number;
  content: Record<string, unknown>;
}

export type DecryptResult =
  | { kind: 'decrypted'; content: Record<string, unknown>; senderDevice: string | null; confirmed: boolean }
  | { kind: 'waiting' }
  | { kind: 'unverified' }
  | { kind: 'failed' };

export interface BackupSession {
  first_message_index: number;
  forwarded_count: number;
  is_verified: boolean;
  session_data: Record<string, unknown>;
}

export type BackupRooms = Record<string, { sessions: Record<string, BackupSession> }>;

export interface KeyBundle {
  data: Uint8Array;
  info: string;
}

export interface ReceivedKeyBundle {
  url: string;
  info: string;
}

export interface PendingKeyBundle {
  roomId: string;
  inviterId: string;
  since: number;
}

export interface RoomCrypto {
  missingSessions(userIds: string[]): Promise<KeyRequest | null>;
  shareRoomKey(roomId: string, userIds: string[]): Promise<KeyRequest[]>;
  changedIdentities(userIds: string[]): Promise<string[]>;
  encrypt(roomId: string, content: string): Promise<string>;
  decrypt(roomId: string, event: EncryptedEvent): Promise<DecryptResult>;
  importBackup(rooms: BackupRooms): Promise<number>;
  buildKeyBundle(roomId: string): Promise<KeyBundle | null>;
  shareKeyBundle(userId: string, roomId: string, url: string, info: string): Promise<KeyRequest[]>;
  awaitKeyBundle(roomId: string, inviterId: string): Promise<void>;
  pendingKeyBundles(): Promise<PendingKeyBundle[]>;
  receivedKeyBundle(roomId: string, senderId: string): Promise<ReceivedKeyBundle | null>;
  importKeyBundle(roomId: string, senderId: string, data: Uint8Array): Promise<boolean>;
  forgetKeyBundle(roomId: string): Promise<void>;
}

const WAITING = new Set([DecryptionErrorCode.MissingRoomKey, DecryptionErrorCode.UnknownMessageIndex]);
const UNVERIFIED = new Set([DecryptionErrorCode.UnsignedSenderDevice, DecryptionErrorCode.SenderIdentityVerificationViolation]);

const errorCode = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'number' ? code as DecryptionErrorCode : null;
};

const userIds = (ids: string[]) => ids.map((id) => new UserId(id));

const rotations = new Map<string, number>();
const chatOfRoom = (roomId: string) => roomId.slice(1, roomId.indexOf(':'));

export const setChatRotation = (chatId: string, messages: number | null) => {
  if (messages && messages > 0) rotations.set(chatId, Math.ceil(messages));
  else rotations.delete(chatId);
};

const IDENTITY_CHANGE = 'users that were verified have changed their identity';

const IDENTITY_CHANGED = 'A verified member changed their identity.';

export class IdentityChanged extends Error {
  constructor() { super(IDENTITY_CHANGED); }
}

export const isIdentityChanged = (error: unknown) => error instanceof Error && error.message === IDENTITY_CHANGED;

const isIdentityChange = (error: unknown) => (error instanceof Error ? error.message : String(error)).includes(IDENTITY_CHANGE);

export const encryptionSettings = () => {
  const settings = new EncryptionSettings();
  settings.sharingStrategy = CollectStrategy.identityBasedStrategy();
  settings.historyVisibility = HistoryVisibility.Shared;
  return settings;
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const sessionText = (data: Record<string, unknown>) => {
  const { ephemeral, mac, ciphertext } = data;
  return typeof ephemeral === 'string' && typeof mac === 'string' && typeof ciphertext === 'string' ? { ephemeral, mac, ciphertext } : null;
};

const release = (value: { free(): void }) => {
  try {
    value.free();
  } catch {
    return;
  }
};

export const createRoomCrypto = (machine: OlmMachine): RoomCrypto => ({
  async missingSessions(ids) {
    const request = await machine.getMissingSessions(userIds(ids));
    return request ? toKeyRequest(request) : null;
  },
  async shareRoomKey(roomId, ids) {
    const settings = encryptionSettings();
    const rotation = rotations.get(chatOfRoom(roomId));
    if (rotation) settings.rotationPeriodMessages = BigInt(rotation);
    const requests = await machine.shareRoomKey(new RoomId(roomId), userIds(ids), settings).catch((error: unknown) => {
      throw isIdentityChange(error) ? new IdentityChanged() : error;
    });
    return requests.map((request) => toKeyRequest(request as OutgoingKeyRequest)).filter((request): request is KeyRequest => request !== null);
  },
  async changedIdentities(ids) {
    const changed: string[] = [];
    for (const id of ids) {
      const identity = await machine.getIdentity(new UserId(id));
      if (identity && !('trustsOurOwnDevice' in identity) && identity.hasVerificationViolation()) changed.push(id);
      identity?.free();
    }
    return changed;
  },
  async encrypt(roomId, content) {
    return machine.encryptRoomEvent(new RoomId(roomId), ROOM_MESSAGE, content);
  },
  async decrypt(roomId, { sender, eventId, sentAt, content }) {
    const event = JSON.stringify({ type: 'm.room.encrypted', sender, event_id: eventId, origin_server_ts: sentAt, room_id: roomId, content });
    const attempt = async (requirement: TrustRequirement): Promise<DecryptResult> => {
      const decrypted = await machine.decryptRoomEvent(event, new RoomId(roomId), new DecryptionSettings(requirement));
      try {
        const parsed = JSON.parse(decrypted.event) as { type?: unknown; content?: unknown };
        if (decrypted.sender.toString() !== sender || parsed.type !== ROOM_MESSAGE || !isObject(parsed.content)) return { kind: 'failed' };
        const shield = decrypted.shieldState(false);
        if (requirement === TrustRequirement.Untrusted && shield.code !== ShieldStateCode.AuthenticityNotGuaranteed) return { kind: 'waiting' };
        return {
          kind: 'decrypted', content: parsed.content, senderDevice: decrypted.senderDevice?.toString() ?? null,
          confirmed: requirement === TrustRequirement.CrossSigned,
        };
      } finally {
        decrypted.free();
      }
    };
    try {
      return await attempt(TrustRequirement.CrossSigned);
    } catch (error) {
      const code = errorCode(error);
      if (code === DecryptionErrorCode.UnknownSenderDevice) return attempt(TrustRequirement.Untrusted).catch(() => ({ kind: 'waiting' }));
      if (code !== null && WAITING.has(code)) return { kind: 'waiting' };
      if (code !== null && UNVERIFIED.has(code)) return { kind: 'unverified' };
      return { kind: 'failed' };
    }
  },
  async importBackup(rooms) {
    const keys = await machine.getBackupKeys();
    const key = keys.decryptionKey;
    const version = keys.backupVersion;
    if (!key || !version) {
      key?.free();
      return 0;
    }
    const sessions = new Map<RoomId, Map<string, unknown>>();
    try {
      for (const [roomId, room] of Object.entries(rooms)) {
        const inRoom = new Map<string, unknown>();
        for (const [sessionId, backed] of Object.entries(room.sessions)) {
          const data = sessionText(backed.session_data);
          if (!data) continue;
          try {
            inRoom.set(sessionId, JSON.parse(key.decryptV1(data.ephemeral, data.mac, data.ciphertext)));
          } catch {
            continue;
          }
        }
        if (inRoom.size) sessions.set(new RoomId(roomId), inRoom);
      }
    } finally {
      key.free();
    }
    if (!sessions.size) return 0;
    const result = await machine.importBackedUpRoomKeys(sessions, () => undefined, version);
    return result.importedCount;
  },
  async buildKeyBundle(roomId) {
    const bundle = await machine.buildRoomKeyBundle(new RoomId(roomId));
    if (!bundle) return null;
    try {
      const info = bundle.mediaEncryptionInfo;
      return info ? { data: bundle.encryptedData, info } : null;
    } finally {
      bundle.free();
    }
  },
  async shareKeyBundle(userId, roomId, url, info) {
    const requests = await machine.shareRoomKeyBundleData(new UserId(userId), new RoomId(roomId), url, info, CollectStrategy.identityBasedStrategy());
    return requests.map((request) => toKeyRequest(request as OutgoingKeyRequest)).filter((request): request is KeyRequest => request !== null);
  },
  async awaitKeyBundle(roomId, inviterId) {
    await machine.storeRoomPendingKeyBundle(new RoomId(roomId), new UserId(inviterId));
  },
  async pendingKeyBundles() {
    const pending = await machine.getAllRoomsPendingKeyBundles();
    return pending.map((details) => {
      const entry = { roomId: details.roomId.toString(), inviterId: details.inviterId.toString(), since: details.inviteAcceptedAtMillis };
      details.free();
      return entry;
    });
  },
  async receivedKeyBundle(roomId, senderId) {
    const data = await machine.getReceivedRoomKeyBundleData(new RoomId(roomId), new UserId(senderId));
    if (!data) return null;
    try {
      return { url: data.url, info: data.encryptionInfo };
    } finally {
      data.free();
    }
  },
  async importKeyBundle(roomId, senderId, bytes) {
    const data = await machine.getReceivedRoomKeyBundleData(new RoomId(roomId), new UserId(senderId));
    if (!data) return false;
    try {
      await machine.receiveRoomKeyBundle(data, bytes);
      return true;
    } finally {
      release(data);
    }
  },
  async forgetKeyBundle(roomId) {
    await machine.clearRoomPendingKeyBundle(new RoomId(roomId));
  },
});
