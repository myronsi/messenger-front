import { useCallback } from 'react';
import { apiClient } from '@/shared/api/client';
import { contractData } from '@/shared/api/tasks';
import type { CryptoRuntime } from './cryptoRuntime';
import { matrixUser, serverNameOf } from './encryptedChats';
import { useE2eeSession } from './useE2eeSession';

type Runtime = Pick<CryptoRuntime, 'use'>;
export type MasterKeyQuery = (matrixUserIds: string[]) => Promise<ReadonlySet<string>>;

const USER_ID = /^\d+$/;

const queryMasterKeys: MasterKeyQuery = async (matrixUserIds) => {
  const keys = contractData(await apiClient.POST('/e2ee/keys/query', {
    body: { device_keys: Object.fromEntries(matrixUserIds.map((userId) => [userId, []])) },
  }));
  return new Set(Object.keys(keys.master_keys ?? {}));
};

export const peopleWithoutSetup = async (runtime: Runtime, userIds: readonly string[], query: MasterKeyQuery = queryMasterKeys) => {
  const known = userIds.filter((id) => USER_ID.test(id));
  const unknown = userIds.filter((id) => !USER_ID.test(id));
  if (!known.length) return unknown;
  const server = await runtime.use(async (_engine, ownUserId) => serverNameOf(ownUserId));
  const withKeys = await query(known.map((id) => matrixUser(id, server)));
  return [...unknown, ...known.filter((id) => !withKeys.has(matrixUser(id, server)))];
};

export const usePeopleSetupCheck = () => {
  const { session, state } = useE2eeSession();
  const runtime = state.status === 'ready' && session ? session.runtime : null;
  return useCallback(
    (userIds: readonly string[]) => (runtime ? peopleWithoutSetup(runtime, userIds) : Promise.resolve([...userIds])),
    [runtime],
  );
};
