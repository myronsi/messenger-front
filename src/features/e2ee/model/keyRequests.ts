import { RequestType } from '@matrix-org/matrix-sdk-crypto-wasm';
import type {
  KeysBackupRequest,
  KeysClaimRequest,
  KeysQueryRequest,
  KeysUploadRequest,
  RoomMessageRequest,
  SignatureUploadRequest,
  ToDeviceRequest,
  UploadSigningKeysRequest,
} from '@matrix-org/matrix-sdk-crypto-wasm';

export type KeyCall =
  | { kind: 'keys-upload'; body: string }
  | { kind: 'keys-query'; body: string }
  | { kind: 'keys-claim'; body: string }
  | { kind: 'signing-keys-upload'; body: string }
  | { kind: 'signatures-upload'; body: string }
  | { kind: 'to-device'; eventType: string; txnId: string; body: string }
  | { kind: 'backup-keys'; version: string; body: string };

export interface KeyRequest {
  id?: string;
  type?: RequestType;
  call: KeyCall;
}

export type KeySender = (call: KeyCall) => Promise<string>;

export type OutgoingKeyRequest =
  | KeysUploadRequest
  | KeysQueryRequest
  | KeysClaimRequest
  | ToDeviceRequest
  | SignatureUploadRequest
  | RoomMessageRequest
  | KeysBackupRequest;

const callOf = (request: OutgoingKeyRequest): KeyCall | null => {
  switch (request.type) {
    case RequestType.KeysUpload:
      return { kind: 'keys-upload', body: request.body };
    case RequestType.KeysQuery:
      return { kind: 'keys-query', body: request.body };
    case RequestType.KeysClaim:
      return { kind: 'keys-claim', body: request.body };
    case RequestType.SignatureUpload:
      return { kind: 'signatures-upload', body: request.body };
    case RequestType.ToDevice: {
      const toDevice = request as ToDeviceRequest;
      return { kind: 'to-device', eventType: toDevice.event_type, txnId: toDevice.txn_id, body: toDevice.body };
    }
    case RequestType.KeysBackup: {
      const backup = request as KeysBackupRequest;
      return { kind: 'backup-keys', version: backup.version, body: backup.body };
    }
    default:
      return null;
  }
};

export const toKeyRequest = (request: OutgoingKeyRequest): KeyRequest | null => {
  const call = callOf(request);
  return call && { id: request.id, type: request.type, call };
};

export const signingKeysRequest = (request: UploadSigningKeysRequest): KeyRequest => ({
  call: { kind: 'signing-keys-upload', body: request.body },
});
