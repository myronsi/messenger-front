import { RequestType } from '@matrix-org/matrix-sdk-crypto-wasm';
import type {
  KeysBackupRequest,
  KeysClaimRequest,
  KeysQueryRequest,
  KeysUploadRequest,
  OlmMachine,
  RoomMessageRequest,
  SignatureUploadRequest,
  ToDeviceRequest,
  UploadSigningKeysRequest,
} from '@matrix-org/matrix-sdk-crypto-wasm';

export const e2eePrefix = '/api/v2/e2ee';

export type KeyHttpRequest = {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  body?: string;
};

export type KeyTransport = (request: KeyHttpRequest) => Promise<string>;

export type OutgoingKeyRequest =
  | KeysUploadRequest
  | KeysQueryRequest
  | KeysClaimRequest
  | ToDeviceRequest
  | SignatureUploadRequest
  | RoomMessageRequest
  | KeysBackupRequest;

const segment = (value: string) => encodeURIComponent(value);

export function toHttpRequest(request: OutgoingKeyRequest): KeyHttpRequest {
  switch (request.type) {
    case RequestType.KeysUpload:
      return { method: 'POST', path: `${e2eePrefix}/keys/upload`, body: request.body };
    case RequestType.KeysQuery:
      return { method: 'POST', path: `${e2eePrefix}/keys/query`, body: request.body };
    case RequestType.KeysClaim:
      return { method: 'POST', path: `${e2eePrefix}/keys/claim`, body: request.body };
    case RequestType.ToDevice: {
      const toDevice = request as ToDeviceRequest;
      return {
        method: 'PUT',
        path: `${e2eePrefix}/to-device/${segment(toDevice.event_type)}/${segment(toDevice.txn_id)}`,
        body: toDevice.body,
      };
    }
    case RequestType.SignatureUpload:
      return { method: 'POST', path: `${e2eePrefix}/keys/signatures/upload`, body: request.body };
    case RequestType.KeysBackup: {
      const backup = request as KeysBackupRequest;
      return {
        method: 'PUT',
        path: `${e2eePrefix}/room-keys/keys?version=${segment(backup.version)}`,
        body: backup.body,
      };
    }
    case RequestType.RoomMessage:
      throw new Error('room messages are not sent through the key API');
  }
  throw new Error(`unknown key request type ${String(request.type)}`);
}

export function signingKeysHttpRequest(request: UploadSigningKeysRequest): KeyHttpRequest {
  return { method: 'POST', path: `${e2eePrefix}/keys/device-signing/upload`, body: request.body };
}

export async function flushOutgoingRequests(machine: OlmMachine, transport: KeyTransport): Promise<number> {
  let sent = 0;
  for (;;) {
    const requests = (await machine.outgoingRequests()) as OutgoingKeyRequest[];
    if (requests.length === 0) return sent;
    for (const request of requests) {
      const response = await transport(toHttpRequest(request));
      await machine.markRequestAsSent(request.id, request.type, response);
      sent += 1;
    }
  }
}
