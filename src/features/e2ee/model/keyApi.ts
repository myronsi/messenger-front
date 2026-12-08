import { apiClient } from '@/shared/api/client';
import type { components } from '@/shared/api/generated/schema';
import { problemCode, problemStatus } from '@/shared/api/problem';
import { contractData } from '@/shared/api/tasks';
import type { KeyCall } from './keyRequests';
import { createToDeviceGzip, type ToDeviceGzip } from './toDeviceGzip';
import type { E2eeSync } from './syncTypes';

type Schemas = components['schemas'];
export type E2eeObject = Schemas['E2EEObject'];
export type BackupVersion = Schemas['E2EEBackupVersion'];
export type ReauthGrant = Schemas['E2EEReauthGrant'] & { strong?: boolean };
export type ReauthProof = { password: string; code?: string } | { recovery_verifier: string; code?: string };

const parsed = <T,>(body: string) => JSON.parse(body) as T;
const answer = (result: { data?: unknown; error?: unknown; response: Response }) => JSON.stringify(contractData(result) ?? {});

export const isE2eeUnavailable = (error: unknown) => problemStatus(error) === 501;
export const isReauthRequired = (error: unknown) => problemStatus(error) === 403 && problemCode(error) === 'reauth_required';
export const isNotFound = (error: unknown) => problemStatus(error) === 404;

const RATE_RETRIES = 5;
const MAX_RETRY_AFTER_S = 60;
export const MAX_RATE_WAIT_S = 30;

type ApiResult = { data?: unknown; error?: unknown; response: Response };

const waitSeconds = (seconds: number) => new Promise<void>((resolve) => { setTimeout(resolve, seconds * 1000); });

const retryAfterOf = (response: Response) => {
  const seconds = Number(response.headers.get('Retry-After'));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, MAX_RETRY_AFTER_S) : 1;
};

export const withRateRetry = async (request: () => Promise<ApiResult>, wait: (seconds: number) => Promise<void> = waitSeconds) => {
  let waited = 0;
  for (let attempt = 0; ; attempt += 1) {
    const result = await request();
    const delay = Math.min(retryAfterOf(result.response), MAX_RATE_WAIT_S - waited);
    if (result.response.status !== 429 || attempt >= RATE_RETRIES || delay <= 0) return result;
    waited += delay;
    await wait(delay);
  }
};

const gzip = createToDeviceGzip();

export const sendToDevice = async (call: Extract<KeyCall, { kind: 'to-device' }>, packer: ToDeviceGzip = gzip): Promise<ApiResult> => {
  const params = { path: { event_type: call.eventType, txn_id: call.txnId } };
  const body = parsed<Schemas['E2EEToDeviceRequest']>(call.body);
  const packed = await packer.pack(call.body);
  if (packed) {
    const result = await apiClient.PUT('/e2ee/to-device/{event_type}/{txn_id}', {
      params, body, bodySerializer: () => packed, headers: { 'Content-Encoding': 'gzip' },
    });
    if (!packer.refusedBy(result.response)) return result;
  }
  return apiClient.PUT('/e2ee/to-device/{event_type}/{txn_id}', { params, body });
};

const keyCall = (call: KeyCall): Promise<ApiResult> => {
  switch (call.kind) {
    case 'keys-upload':
      return apiClient.POST('/e2ee/keys/upload', { body: parsed<Schemas['E2EEKeysUploadRequest']>(call.body) });
    case 'keys-query':
      return apiClient.POST('/e2ee/keys/query', { body: parsed<Schemas['E2EEKeysQueryRequest']>(call.body) });
    case 'keys-claim':
      return apiClient.POST('/e2ee/keys/claim', { body: parsed<Schemas['E2EEKeysClaimRequest']>(call.body) });
    case 'signing-keys-upload':
      return apiClient.POST('/e2ee/keys/device-signing/upload', { body: parsed<Schemas['E2EESigningKeysRequest']>(call.body) });
    case 'signatures-upload':
      return apiClient.POST('/e2ee/keys/signatures/upload', { body: parsed<Schemas['E2EESignaturesUploadRequest']>(call.body) });
    case 'to-device':
      return sendToDevice(call);
    case 'backup-keys':
      return apiClient.PUT('/e2ee/room-keys/keys', {
        params: { query: { version: call.version } },
        body: parsed<Schemas['E2EEBackupKeys']>(call.body),
      });
  }
};

export const sendKeyCall = async (call: KeyCall): Promise<string> => answer(await withRateRetry(() => keyCall(call)));

export const keyApi = {
  send: sendKeyCall,
  sync: async (since: string | null): Promise<E2eeSync> => contractData(
    await apiClient.GET('/e2ee/sync', { params: { query: since ? { since } : {} } }),
  ),
  reauth: async (proof: ReauthProof): Promise<ReauthGrant> => contractData(await apiClient.POST('/e2ee/reauth', { body: proof })),
  getAccountData: async (type: string): Promise<E2eeObject | null> => {
    const result = await apiClient.GET('/e2ee/account-data/{type}', { params: { path: { type } } });
    if (result.response.status === 404) return null;
    return contractData(result);
  },
  putAccountData: async (type: string, content: E2eeObject) => {
    contractData(await apiClient.PUT('/e2ee/account-data/{type}', { params: { path: { type } }, body: { content } }));
  },
  getBackup: async (): Promise<BackupVersion | null> => {
    const result = await apiClient.GET('/e2ee/room-keys/version');
    if (result.response.status === 404) return null;
    return contractData(result);
  },
  getBackupKeys: async (version: string, from?: string): Promise<Schemas['E2EEBackupKeys']> => contractData(
    await apiClient.GET('/e2ee/room-keys/keys', { params: { query: from ? { version, from } : { version } } }),
  ),
  createBackup: async (algorithm: string, authData: E2eeObject) => contractData(
    await apiClient.POST('/e2ee/room-keys/version', { body: { algorithm, auth_data: authData } }),
  ).version,
};

export type KeyApi = typeof keyApi;
