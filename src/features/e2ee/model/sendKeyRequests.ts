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

const SECRET_REQUEST = 'm.secret.request';

const independent = (request: KeyRequest) => request.call.kind === 'to-device' && request.call.eventType === SECRET_REQUEST;

const inRuns = (requests: KeyRequest[]) => requests.reduce<KeyRequest[][]>((runs, request) => {
  const last = runs[runs.length - 1];
  if (last && independent(request) && independent(last[0])) last.push(request);
  else runs.push([request]);
  return runs;
}, []);

const sendOne = async (send: KeyApi['send'], request: KeyRequest) => sendInChunks(send, request.call).catch((error: unknown) => {
  throw request.call.kind === 'keys-upload' && problemStatus(error) === 409 && problemCode(error) === 'conflict' ? new DeviceKeysLost() : error;
});

export const sendKeyRequests = async (engine: CryptoEngine, send: KeyApi['send'], requests: KeyRequest[]) => {
  for (const run of inRuns(requests)) {
    const responses = await Promise.allSettled(run.map((request) => sendOne(send, request)));
    for (const [index, request] of run.entries()) {
      const response = responses[index];
      if (response.status === 'fulfilled' && request.id && request.type !== undefined) await engine.markSent(request.id, request.type, response.value);
    }
    const failed = responses.find((response) => response.status === 'rejected');
    if (failed) throw failed.reason;
  }
};
