import type { OfflineBackend } from './backend';
import { createDeviceOfflineKeys, type OfflineKeys } from './cipher';

export type OfflineKeySource = 'server' | 'device';

const KEYS = 'keys';
const SOURCE = 'keySource';

export interface OpenedKeys {
  keys: OfflineKeys;
  fresh: boolean;
  replaced: boolean;
}

export const openOfflineKeys = async (
  store: Pick<OfflineBackend, 'getMeta' | 'setMeta'>,
  source: OfflineKeySource,
  fetchServerKeys: () => Promise<OfflineKeys>,
): Promise<OpenedKeys> => {
  const kept = await store.getMeta<OfflineKeys>(KEYS);
  const keptSource = (await store.getMeta<OfflineKeySource>(SOURCE)) ?? 'server';
  if (kept && keptSource === source) return { keys: kept, fresh: false, replaced: false };
  const keys = source === 'device' ? await createDeviceOfflineKeys() : await fetchServerKeys();
  await store.setMeta(KEYS, keys);
  await store.setMeta(SOURCE, source);
  return { keys, fresh: true, replaced: !!kept };
};
