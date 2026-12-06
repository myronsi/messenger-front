import { useSyncExternalStore } from 'react';
import type { EntityId } from '@/shared/api/entityId';
import { onAccountCleared } from '@/shared/auth/accountStorage';
import { onDecryptedText } from '@/shared/lib/encryptedText';
import { readImportHeader } from '@/shared/lib/importHeader';

interface KnownNames {
  importerId: string;
  names: ReadonlyMap<string, string>;
}

const known = new Map<string, KnownNames>();
const listeners = new Set<() => void>();
let version = 0;

const notify = () => {
  version += 1;
  listeners.forEach((listener) => listener());
};

export const rememberImportNames = (importId: EntityId, importerId: EntityId, senders: Record<string, string>) => {
  known.set(String(importId), { importerId: String(importerId), names: new Map(Object.entries(senders)) });
  notify();
};

export const forgetImportNames = () => {
  if (!known.size) return;
  known.clear();
  notify();
};

export const hasImportNames = (importId: EntityId) => known.has(String(importId));

onAccountCleared(forgetImportNames);

export const importNameOf = (importId: EntityId, key: string | null | undefined, importerId: EntityId | null | undefined): string | null => {
  const entry = key ? known.get(String(importId)) : undefined;
  if (!entry || !key || importerId === null || importerId === undefined || entry.importerId !== String(importerId)) return null;
  return entry.names.get(key) ?? null;
};

onDecryptedText((read, _text, header) => {
  const parsed = readImportHeader(header);
  if (parsed) rememberImportNames(parsed.importId, read.senderId, parsed.senders);
});

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useImportNamesVersion = () => useSyncExternalStore(subscribe, () => version, () => version);
