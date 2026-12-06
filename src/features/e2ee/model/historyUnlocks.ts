import { keyApi } from './keyApi';
import { listPasskeyUnlocks, removePasskeyUnlock, type PasskeyUnlock } from './passkeyUnlock';

export type { PasskeyUnlock } from './passkeyUnlock';

export const findHistoryUnlock = async (credentialId: string) =>
  (await listPasskeyUnlocks(keyApi)).find((unlock) => unlock.credentialId === credentialId) ?? null;

export const removeHistoryUnlock = async (unlock: PasskeyUnlock, proof: { password: string; code?: string }) => {
  await keyApi.reauth(proof);
  await removePasskeyUnlock(keyApi, unlock.keyId);
};
