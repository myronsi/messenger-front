import { BackupDecryptionKey, DeviceLists, UserId } from '@matrix-org/matrix-sdk-crypto-wasm';
import type { OlmMachine } from '@matrix-org/matrix-sdk-crypto-wasm';
import { canonicalJson } from './canonicalJson';
import { signingKeysRequest, toKeyRequest, type KeyRequest, type OutgoingKeyRequest } from './keyRequests';
import { createRoomCrypto, type RoomCrypto } from './roomCrypto';
import type { E2eeSync } from './syncTypes';
import { createVerifications, type Verifications } from './verification';

export interface CrossSigningSeeds {
  master: string;
  selfSigning: string;
  userSigning: string;
}

export interface PreparedBackup {
  algorithm: string;
  authData: Record<string, unknown>;
  privateKey: string;
}

export interface ServerBackup {
  version: string;
  publicKey: string;
}

export interface KeptSecrets {
  crossSigning?: CrossSigningSeeds;
  backup?: { privateKey: string; version: string };
}

export interface EngineStatus {
  crossSigning: boolean;
  backupVersion: string | null;
  deviceVerified?: boolean;
}

export interface CryptoEngine extends RoomCrypto, Verifications {
  identity(): Promise<{ curve25519: string; ed25519: string }>;
  outgoing(): Promise<KeyRequest[]>;
  markSent(id: string, type: number, response: string): Promise<void>;
  receiveSync(sync: E2eeSync): Promise<number>;
  trackUsers(userIds: string[]): Promise<void>;
  bootstrapCrossSigning(): Promise<KeyRequest[]>;
  exportCrossSigning(): Promise<CrossSigningSeeds | null>;
  ownKeysQuery(userId: string): Promise<KeyRequest | null>;
  keptCrossSigning(userId: string): Promise<CrossSigningSeeds | null>;
  keptBackupKey(server: ServerBackup): Promise<string | null>;
  importSecrets(userId: string, secrets: KeptSecrets, server: ServerBackup | null): Promise<KeptSecrets>;
  prepareBackup(): Promise<PreparedBackup>;
  activateBackup(version: string): Promise<void>;
  status(): Promise<EngineStatus>;
  close(): Promise<void>;
}

const backupPublicKey = (privateKey: string) => {
  try {
    const key = BackupDecryptionKey.fromBase64(privateKey);
    const publicKey = key.megolmV1PublicKey.publicKeyBase64;
    key.free();
    return publicKey;
  } catch {
    return null;
  }
};

const known = (request: KeyRequest | null): request is KeyRequest => request !== null;

const PUBLIC_KEY_MISMATCH = "doesn't match the public key that was uploaded to the server";

const onlyMismatch = (error: unknown) => {
  if ((error instanceof Error ? error.message : String(error)).includes(PUBLIC_KEY_MISMATCH)) return null;
  throw error;
};

export const createCryptoEngine = (machine: OlmMachine): CryptoEngine => {
  let pendingBackup: BackupDecryptionKey | null = null;
  const { noteToDevice, noteKeyCounts, screenToDevice, ...verifications } = createVerifications(machine);
  const exportCrossSigning = async (): Promise<CrossSigningSeeds | null> => {
    const keys = await machine.exportCrossSigningKeys();
    if (!keys?.masterKey || !keys.self_signing_key || !keys.userSigningKey) return null;
    return { master: keys.masterKey, selfSigning: keys.self_signing_key, userSigning: keys.userSigningKey };
  };
  const keptCrossSigning = async (userId: string) => {
    const identity = await machine.getIdentity(new UserId(userId));
    if (!identity || !('trustsOurOwnDevice' in identity) || !identity.isVerified()) return null;
    return exportCrossSigning();
  };
  return {
    ...createRoomCrypto(machine),
    ...verifications,
    async identity() {
      const keys = machine.identityKeys;
      return { curve25519: keys.curve25519.toBase64(), ed25519: keys.ed25519.toBase64() };
    },
    async outgoing() {
      const requests = (await machine.outgoingRequests()) as OutgoingKeyRequest[];
      const backup = await machine.isBackupEnabled() ? await machine.backupRoomKeys() : undefined;
      return [...requests, ...(backup ? [backup] : [])].map(toKeyRequest).filter(known);
    },
    async markSent(id, type, response) {
      await machine.markRequestAsSent(id, type, response);
    },
    async receiveSync(sync) {
      const counts = new Map(Object.entries(sync.device_one_time_keys_count));
      const fallback = new Set(sync.device_unused_fallback_key_types);
      noteKeyCounts(counts, fallback);
      const processed = await machine.receiveSyncChanges(
        JSON.stringify(await screenToDevice(sync.to_device.events)),
        new DeviceLists(
          sync.device_lists.changed.map((id) => new UserId(id)),
          sync.device_lists.left.map((id) => new UserId(id)),
        ),
        counts,
        fallback,
      );
      noteToDevice(processed.map((event) => event.rawEvent));
      return processed.length;
    },
    async trackUsers(userIds) {
      await machine.updateTrackedUsers(userIds.map((id) => new UserId(id)));
    },
    async bootstrapCrossSigning() {
      const requests = await machine.bootstrapCrossSigning(true);
      const upload = requests.uploadKeysRequest ? toKeyRequest(requests.uploadKeysRequest as OutgoingKeyRequest) : null;
      return [upload, signingKeysRequest(requests.uploadSigningKeysRequest), toKeyRequest(requests.uploadSignaturesRequest)].filter(known);
    },
    exportCrossSigning,
    async ownKeysQuery(userId) {
      return toKeyRequest(machine.queryKeysForUsers([new UserId(userId)]));
    },
    keptCrossSigning,
    async keptBackupKey(server) {
      const keys = await machine.getBackupKeys();
      const decryption = keys.decryptionKey;
      const privateKey = decryption?.toBase64();
      decryption?.free();
      if (!privateKey || keys.backupVersion !== server.version) return null;
      return backupPublicKey(privateKey) === server.publicKey ? privateKey : null;
    },
    async importSecrets(userId, secrets, server) {
      const imported: KeptSecrets = {};
      if (secrets.crossSigning && !await keptCrossSigning(userId)) {
        const { master, selfSigning, userSigning } = secrets.crossSigning;
        const status = await machine.importCrossSigningKeys(master, selfSigning, userSigning).catch(onlyMismatch);
        if (status?.hasMaster && status.hasSelfSigning && status.hasUserSigning && await keptCrossSigning(userId)) imported.crossSigning = secrets.crossSigning;
      }
      if (secrets.backup && server && backupPublicKey(secrets.backup.privateKey) === server.publicKey) {
        const key = BackupDecryptionKey.fromBase64(secrets.backup.privateKey);
        try {
          await machine.saveBackupDecryptionKey(key, server.version);
          await machine.enableBackupV1(server.publicKey, server.version);
        } finally {
          key.free();
        }
        imported.backup = { privateKey: secrets.backup.privateKey, version: server.version };
      }
      return imported;
    },
    async prepareBackup() {
      pendingBackup?.free();
      pendingBackup = BackupDecryptionKey.createRandomKey();
      const publicKey = pendingBackup.megolmV1PublicKey;
      const unsigned = { public_key: publicKey.publicKeyBase64 };
      const signatures = await machine.sign(canonicalJson(unsigned));
      return {
        algorithm: publicKey.algorithm,
        authData: { ...unsigned, signatures: JSON.parse(signatures.asJSON()) as Record<string, unknown> },
        privateKey: pendingBackup.toBase64(),
      };
    },
    async activateBackup(version) {
      if (!pendingBackup) throw new Error('no backup key is prepared');
      const key = pendingBackup;
      await machine.saveBackupDecryptionKey(key, version);
      await machine.enableBackupV1(key.megolmV1PublicKey.publicKeyBase64, version);
      pendingBackup = null;
      key.free();
    },
    async status() {
      const crossSigning = await machine.crossSigningStatus();
      const backup = await machine.getBackupKeys();
      const enabled = await machine.isBackupEnabled();
      const own = await machine.getDevice(machine.userId, machine.deviceId);
      const identity = await machine.getIdentity(machine.userId);
      const deviceVerified = !!own?.isCrossSignedByOwner() || (!!identity && 'trustsOurOwnDevice' in identity && identity.isVerified());
      own?.free();
      identity?.free();
      return {
        crossSigning: crossSigning.hasMaster && crossSigning.hasSelfSigning && crossSigning.hasUserSigning,
        backupVersion: enabled ? backup.backupVersion ?? null : null,
        deviceVerified,
      };
    },
    async close() {
      pendingBackup?.free();
      pendingBackup = null;
      machine.close();
    },
  };
};
