import { useEffect, useRef, useState } from 'react';
import { decryptedBlob } from './decryptedMedia';
import type { EncryptedFile } from './encryptedFile';

const PREFIX = 'e2ee-media:';
const KEEP_MS = 5_000;

interface Source { url: string; file: EncryptedFile; type: string }
interface Entry { users: number; promise: Promise<string>; objectUrl?: string; timer?: ReturnType<typeof setTimeout> }

const sources = new Map<string, Source>();
const entries = new Map<string, Entry>();

export const isDecryptedSource = (value?: string | null): value is string => !!value && value.startsWith(PREFIX);

export const decryptedSource = (url: string, file: EncryptedFile, type: string) => {
  const source = `${PREFIX}${file.url}/${file.hashes.sha256}`;
  if (!sources.has(source)) sources.set(source, { url, file, type });
  return source;
};

const sourceOf = (source: string) => {
  const found = sources.get(source);
  if (!found) throw new Error('unknown encrypted media');
  return found;
};

export const decryptedSourceBlob = async (source: string) => {
  const { url, file, type } = sourceOf(source);
  return decryptedBlob(url, file, type);
};

const forget = (source: string, entry: Entry) => {
  if (entries.get(source) !== entry) return;
  entries.delete(source);
  if (entry.objectUrl) URL.revokeObjectURL(entry.objectUrl);
};

const entryOf = (source: string) => {
  const existing = entries.get(source);
  if (existing) return existing;
  const entry: Entry = { users: 0, promise: Promise.resolve('') };
  entry.promise = decryptedSourceBlob(source).then((blob) => {
    if (entries.get(source) !== entry) throw new Error('released');
    entry.objectUrl = URL.createObjectURL(blob);
    return entry.objectUrl;
  });
  entry.promise.catch(() => forget(source, entry));
  entries.set(source, entry);
  return entry;
};

export const acquireDecryptedSource = (source: string) => {
  const entry = entryOf(source);
  entry.users += 1;
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = undefined;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    entry.users -= 1;
    if (entry.users === 0) entry.timer = setTimeout(() => forget(source, entry), KEEP_MS);
  };
  return { promise: entry.promise, release };
};

export const peekDecryptedSource = (source: string) => entries.get(source)?.objectUrl;

export const useDecryptedSource = (source: string | undefined, enabled: boolean, onFailure?: () => void, attempt = 0) => {
  const failure = useRef(onFailure);
  failure.current = onFailure;
  const [loaded, setLoaded] = useState<{ source: string; attempt: number; url: string } | null>(null);
  useEffect(() => {
    if (!source || !enabled) return;
    let active = true;
    const lease = acquireDecryptedSource(source);
    lease.promise.then((url) => {
      if (active) setLoaded({ source, attempt, url });
    }, () => {
      if (!active) return;
      setLoaded({ source, attempt, url: '' });
      failure.current?.();
    });
    return () => {
      active = false;
      lease.release();
    };
  }, [source, enabled, attempt]);
  if (!source) return undefined;
  if (loaded?.source === source && loaded.attempt === attempt) return loaded.url || undefined;
  return peekDecryptedSource(source);
};

export const resetDecryptedSources = () => {
  for (const [source, entry] of entries) forget(source, entry);
  sources.clear();
};
