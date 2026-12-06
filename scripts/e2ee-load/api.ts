import type { components } from '@/shared/api/generated/schema';
import { ApiProblem } from '@/shared/api/problem';
import { getTokenSession, getTokenSubject } from '@/shared/auth/tokenClaims';
import type { KeyCall } from '@/features/e2ee/model/keyRequests';
import { createToDeviceGzip } from '@/features/e2ee/model/toDeviceGzip';
import type { E2eeSync } from '@/features/e2ee/model/syncTypes';
import { createTransport, type HttpVersion } from './transport';

type Schemas = components['schemas'];

export interface CallRecord {
  sender: string;
  phase: string;
  kind: string;
  status: number;
  at: number;
  ms: number;
  bytesUp: number;
  bytesDown: number;
  devices: number;
  retries: number;
}

const MAX_RETRIES = 5;
const MAX_RETRY_AFTER_S = 60;
const encoder = new TextEncoder();
const byteLength = (text: string) => encoder.encode(text).length;
const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

const parseBody = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

type DeviceMap = Record<string, Record<string, unknown>>;

const countDevices = (map: DeviceMap | undefined) => Object.values(map ?? {}).reduce((sum, devices) => sum + Object.keys(devices).length, 0);

export const devicesIn = (kind: string, body: string) => {
  if (kind === 'to-device') return countDevices((JSON.parse(body) as { messages?: DeviceMap }).messages);
  if (kind === 'keys-claim') return countDevices((JSON.parse(body) as { one_time_keys?: DeviceMap }).one_time_keys);
  return 0;
};

const keyRoute = (call: KeyCall): [string, string] => {
  switch (call.kind) {
    case 'keys-upload':
      return ['POST', '/e2ee/keys/upload'];
    case 'keys-query':
      return ['POST', '/e2ee/keys/query'];
    case 'keys-claim':
      return ['POST', '/e2ee/keys/claim'];
    case 'signing-keys-upload':
      return ['POST', '/e2ee/keys/device-signing/upload'];
    case 'signatures-upload':
      return ['POST', '/e2ee/keys/signatures/upload'];
    case 'to-device':
      return ['PUT', `/e2ee/to-device/${encodeURIComponent(call.eventType)}/${encodeURIComponent(call.txnId)}`];
    case 'backup-keys':
      return ['PUT', `/e2ee/room-keys/keys?version=${encodeURIComponent(call.version)}`];
  }
};

export interface SignedIn {
  userId: string;
  sessionId: string;
}

export const createClient = (base: string, label: string, records: CallRecord[], http: HttpVersion = '2', gzipOn = false) => {
  const transport = createTransport(http);
  let token = '';
  const gzip = createToDeviceGzip(() => gzipOn);
  let phase = 'setup';
  const memberCache = new Map<string, { etag: string; ids: string[] }>();

  const request = async (kind: string, method: string, path: string, body?: string | Uint8Array<ArrayBuffer>, headers: Record<string, string> = {}, json = typeof body === 'string' ? body : undefined) => {
    for (let retries = 0; ; retries += 1) {
      const at = Date.now();
      const started = performance.now();
      const response = await transport.send(base + path, method, {
        'X-Client-Version': 'e2ee-load',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      }, body);
      const { text } = response;
      records.push({
        sender: label, phase, kind, status: response.status, at, ms: performance.now() - started,
        bytesUp: typeof body === 'string' ? byteLength(body) : body?.length ?? 0, bytesDown: byteLength(text),
        devices: json ? devicesIn(kind, json) : 0, retries,
      });
      if (response.status !== 429 || retries >= MAX_RETRIES) return { response, text };
      const seconds = Number(response.headers.get('Retry-After'));
      await wait((Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, MAX_RETRY_AFTER_S) : 1) * 1000);
    }
  };

  const rawCall = async <T,>(kind: string, method: string, path: string, body?: string, headers?: Record<string, string>) => {
    const { response, text } = await request(kind, method, path, body, headers);
    if (!response.ok && response.status !== 304) throw new ApiProblem(response.status, text ? parseBody(text) : null, `${method} ${path}: ${response.status}`);
    return { response, data: (text ? JSON.parse(text) : undefined) as T, text };
  };

  const call = <T,>(kind: string, method: string, path: string, body?: unknown, headers?: Record<string, string>) => (
    rawCall<T>(kind, method, path, body === undefined ? undefined : JSON.stringify(body), headers)
  );

  const orNull = async <T,>(task: () => Promise<T>) => {
    try {
      return await task();
    } catch (error) {
      if (error instanceof ApiProblem && error.status === 404) return null;
      throw error;
    }
  };

  return {
    label,
    setPhase(next: string) { phase = next; },
    async login(username: string, password: string): Promise<SignedIn> {
      const { data } = await call<Partial<Schemas['TokenResponse']>>('login', 'POST', '/auth/login', { username, password });
      if (!data.access_token) throw new Error(`${label}: the login did not answer with tokens (two-factor or session limit)`);
      token = data.access_token;
      const userId = getTokenSubject(token);
      const sessionId = getTokenSession(token);
      if (!userId || !sessionId) throw new Error(`${label}: the access token has no subject or session`);
      return { userId, sessionId };
    },
    async logout() {
      if (token) await call('logout', 'POST', '/auth/logout').catch(() => undefined);
      token = '';
      transport.close();
    },
    async reauth(password: string) {
      await call('reauth', 'POST', '/e2ee/reauth', { password });
    },
    async send(keyCall: KeyCall) {
      const [method, path] = keyRoute(keyCall);
      const packed = keyCall.kind === 'to-device' ? await gzip.pack(keyCall.body) : null;
      if (packed) {
        const { response, text } = await request(keyCall.kind, method, path, packed as Uint8Array<ArrayBuffer>, { 'Content-Encoding': 'gzip' }, keyCall.body);
        if (response.ok) return text || '{}';
        if (!gzip.refusedBy(response)) throw new ApiProblem(response.status, text ? parseBody(text) : null, `${method} ${path}: ${response.status}`);
      }
      const { text } = await rawCall(keyCall.kind, method, path, keyCall.body);
      return text || '{}';
    },
    async sync(since: string | null): Promise<E2eeSync> {
      const query = since ? `?since=${encodeURIComponent(since)}` : '';
      return (await call<E2eeSync>('sync', 'GET', `/e2ee/sync${query}`)).data;
    },
    async getAccountData(type: string) {
      return orNull(async () => (await call<Schemas['E2EEObject']>('account-data', 'GET', `/e2ee/account-data/${encodeURIComponent(type)}`)).data);
    },
    async putAccountData(type: string, content: Schemas['E2EEObject']) {
      await call('account-data', 'PUT', `/e2ee/account-data/${encodeURIComponent(type)}`, { content });
    },
    async getBackup() {
      return orNull(async () => (await call<Schemas['E2EEBackupVersion']>('backup', 'GET', '/e2ee/room-keys/version')).data);
    },
    async createBackup(algorithm: string, authData: Schemas['E2EEObject']) {
      return (await call<{ version: string }>('backup', 'POST', '/e2ee/room-keys/version', { algorithm, auth_data: authData })).data.version;
    },
    async memberIds(chatId: string) {
      const cached = memberCache.get(chatId);
      const { response, data } = await call<{ user_ids: (string | number)[] }>(
        'member-ids', 'GET', `/groups/${chatId}/member-ids`, undefined, cached ? { 'If-None-Match': cached.etag } : undefined,
      );
      if (response.status === 304 && cached) return cached.ids;
      const ids = data.user_ids.map(String);
      const etag = response.headers.get('ETag');
      if (etag) memberCache.set(chatId, { etag, ids });
      else memberCache.delete(chatId);
      return ids;
    },
    async removeMember(chatId: string, userId: string) {
      await call('remove-member', 'DELETE', `/groups/${chatId}/participants/${userId}`);
    },
    async sendMessage(chatId: string, envelope: Schemas['E2EEEnvelope'], frankingCommitment: string) {
      const body = { client_temp_id: crypto.randomUUID(), type: 'text', encrypted: envelope, franking_commitment: frankingCommitment };
      return String((await call<{ id: string | number }>('message', 'POST', `/chats/${chatId}/messages`, body)).data.id);
    },
  };
};

export type Client = ReturnType<typeof createClient>;
