import { BackupDecryptionKey, DeviceLists, UserId } from '@matrix-org/matrix-sdk-crypto-wasm';
import type { OlmMachine } from '@matrix-org/matrix-sdk-crypto-wasm';
import { canonicalJson } from './canonicalJson';
import { signingKeysRequest, toKeyRequest, type KeyRequest, type OutgoingKeyRequest } from './keyRequests';
import type { E2eeSync } from './syncTypes';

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

export interface EngineStatus {
  crossSigning: boolean;
  backupVersion: string | null;
}

export interface CryptoEngine {
  identity(): Promise<{ curve25519: string; ed25519: string }>;
  outgoing(): Promise<KeyRequest[]>;
  markSent(id: string, type: number, response: string): Promise<void>;
  receiveSync(sync: E2eeSync): Promise<number>;
  trackUsers(userIds: string[]): Promise<void>;
  bootstrapCrossSigning(): Promise<KeyRequest[]>;
  exportCrossSigning(): Promise<CrossSigningSeeds | null>;
  prepareBackup(): Promise<PreparedBackup>;
  activateBackup(version: string): Promise<void>;
  status(): Promise<EngineStatus>;
  close(): Promise<void>;
}

const known = (request: KeyRequest | null): request is KeyRequest => request !== null;

export const createCryptoEngine = (machine: OlmMachine): CryptoEngine => {
  let pendingBackup: BackupDecryptionKey | null = null;
  return {
    async identity() {
      const keys = machine.identityKeys;
      return { curve25519: keys.curve25519.toBase64(), ed25519: keys.ed25519.toBase64() };
    },
    async outgoing() {
      const requests = (await machine.outgoingRequests()) as OutgoingKeyRequest[];
      return requests.map(toKeyRequest).filter(known);
    },
    async markSent(id, type, response) {
      await machine.markRequestAsSent(id, type, response);
    },
    async receiveSync(sync) {
      const processed = await machine.receiveSyncChanges(
        JSON.stringify(sync.to_device.events),
        new DeviceLists(
          sync.device_lists.changed.map((id) => new UserId(id)),
          sync.device_lists.left.map((id) => new UserId(id)),
        ),
        new Map(Object.entries(sync.device_one_time_keys_count)),
        new Set(sync.device_unused_fallback_key_types),
      );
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
    async exportCrossSigning() {
      const keys = await machine.exportCrossSigningKeys();
      if (!keys?.masterKey || !keys.self_signing_key || !keys.userSigningKey) return null;
      return { master: keys.masterKey, selfSigning: keys.self_signing_key, userSigning: keys.userSigningKey };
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
      return {
        crossSigning: crossSigning.hasMaster && crossSigning.hasSelfSigning && crossSigning.hasUserSigning,
        backupVersion: enabled ? backup.backupVersion ?? null : null,
      };
    },
    async close() {
      pendingBackup?.free();
      pendingBackup = null;
      machine.close();
    },
  };
};
