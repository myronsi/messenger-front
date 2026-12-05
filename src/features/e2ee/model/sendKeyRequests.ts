import { problemCode, problemStatus } from '@/shared/api/problem';
import type { CryptoEngine } from './engine';
import type { KeyApi } from './keyApi';
import type { KeyRequest } from './keyRequests';

export class DeviceKeysLost extends Error {
  constructor() { super('The server holds other keys for this session; the local crypto store was lost.'); }
}

export const sendKeyRequests = async (engine: CryptoEngine, send: KeyApi['send'], requests: KeyRequest[]) => {
  for (const request of requests) {
    const response = await send(request.call).catch((error: unknown) => {
      throw request.call.kind === 'keys-upload' && problemStatus(error) === 409 && problemCode(error) === 'conflict' ? new DeviceKeysLost() : error;
    });
    if (request.id && request.type !== undefined) await engine.markSent(request.id, request.type, response);
  }
};
