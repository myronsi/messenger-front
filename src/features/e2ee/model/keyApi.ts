import { apiClient } from '@/shared/api/client';
import type { components } from '@/shared/api/generated/schema';
import { problemCode, problemStatus } from '@/shared/api/problem';
import { contractData } from '@/shared/api/tasks';
import type { KeyCall } from './keyRequests';
import type { E2eeSync } from './syncTypes';

type Schemas = components['schemas'];
export type E2eeObject = Schemas['E2EEObject'];
export type BackupVersion = Schemas['E2EEBackupVersion'];
export type ReauthProof = { password: string; code?: string } | { recovery_verifier: string; code?: string };

const parsed = <T,>(body: string) => JSON.parse(body) as T;
const answer = (result: { data?: unknown; error?: unknown; response: Response }) => JSON.stringify(contractData(result) ?? {});

export const isE2eeUnavailable = (error: unknown) => problemStatus(error) === 501;
export const isReauthRequired = (error: unknown) => problemStatus(error) === 403 && problemCode(error) === 'reauth_required';
export const isNotFound = (error: unknown) => problemStatus(error) === 404;

export const sendKeyCall = async (call: KeyCall): Promise<string> => {
  switch (call.kind) {
    case 'keys-upload':
      return answer(await apiClient.POST('/e2ee/keys/upload', { body: parsed<Schemas['E2EEKeysUploadRequest']>(call.body) }));
    case 'keys-query':
      return answer(await apiClient.POST('/e2ee/keys/query', { body: parsed<Schemas['E2EEKeysQueryRequest']>(call.body) }));
    case 'keys-claim':
      return answer(await apiClient.POST('/e2ee/keys/claim', { body: parsed<Schemas['E2EEKeysClaimRequest']>(call.body) }));
    case 'signing-keys-upload':
      return answer(await apiClient.POST('/e2ee/keys/device-signing/upload', { body: parsed<Schemas['E2EESigningKeysRequest']>(call.body) }));
    case 'signatures-upload':
      return answer(await apiClient.POST('/e2ee/keys/signatures/upload', { body: parsed<Schemas['E2EESignaturesUploadRequest']>(call.body) }));
    case 'to-device':
      return answer(await apiClient.PUT('/e2ee/to-device/{event_type}/{txn_id}', {
        params: { path: { event_type: call.eventType, txn_id: call.txnId } },
        body: parsed<Schemas['E2EEToDeviceRequest']>(call.body),
      }));
    case 'backup-keys':
      return answer(await apiClient.PUT('/e2ee/room-keys/keys', {
        params: { query: { version: call.version } },
        body: parsed<Schemas['E2EEBackupKeys']>(call.body),
      }));
  }
};

export const keyApi = {
  send: sendKeyCall,
  sync: async (since: string | null): Promise<E2eeSync> => contractData(
    await apiClient.GET('/e2ee/sync', { params: { query: since ? { since } : {} } }),
  ),
  reauth: async (proof: ReauthProof) => contractData(await apiClient.POST('/e2ee/reauth', { body: proof })),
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
