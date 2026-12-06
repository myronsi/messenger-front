import type { CryptoRuntime } from './cryptoRuntime';
import { flushKeys, matrixUser, serverNameOf } from './encryptedChats';
import type { KeyApi } from './keyApi';

type Runtime = Pick<CryptoRuntime, 'use'>;

const localId = (matrixUserId: string) => matrixUserId.slice(1, matrixUserId.indexOf(':'));

export const trackGroupMembers = (runtime: Runtime, send: KeyApi['send'], memberIds: string[]) => runtime.use(async (engine, ownUserId) => {
  const server = serverNameOf(ownUserId);
  await engine.trackUsers(memberIds.map((id) => matrixUser(id, server)));
  await flushKeys(engine, send);
});

export const changedGroupMembers = (runtime: Runtime, memberIds: string[]) => runtime.use(async (engine, ownUserId) => {
  const server = serverNameOf(ownUserId);
  return (await engine.changedIdentities(memberIds.map((id) => matrixUser(id, server)))).map(localId);
});
