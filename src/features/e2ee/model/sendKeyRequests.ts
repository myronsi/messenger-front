import { problemCode, problemStatus } from '@/shared/api/problem';
import { claimedDevices, MAX_CLAIM_DEVICES, mergeClaims, splitClaim } from './claimChunks';
import type { CryptoEngine } from './engine';
import type { KeyApi } from './keyApi';
import type { KeyCall, KeyRequest } from './keyRequests';

export class DeviceKeysLost extends Error {
  constructor() { super('The server holds other keys for this session; the local crypto store was lost.'); }
}

export const sendInChunks = async (send: KeyApi['send'], call: KeyCall, max = MAX_CLAIM_DEVICES) => {
  if (call.kind !== 'keys-claim' || claimedDevices(call.body) <= max) return send(call);
  const answers: string[] = [];
  for (const body of splitClaim(call.body, max)) answers.push(await send({ kind: 'keys-claim', body }));
  return mergeClaims(answers);
};

export const sendKeyRequests = async (engine: CryptoEngine, send: KeyApi['send'], requests: KeyRequest[]) => {
  for (const request of requests) {
    const response = await sendInChunks(send, request.call).catch((error: unknown) => {
      throw request.call.kind === 'keys-upload' && problemStatus(error) === 409 && problemCode(error) === 'conflict' ? new DeviceKeysLost() : error;
    });
    if (request.id && request.type !== undefined) await engine.markSent(request.id, request.type, response);
  }
};
