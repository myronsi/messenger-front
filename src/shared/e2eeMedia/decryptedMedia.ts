import { acquireMedia } from '@/shared/api/mediaCache';
import { saveBlob } from '@/shared/lib/downloadFile';
import type { EncryptedFileInfo } from './encryptedFile';
import { decryptMedia } from './mediaCrypto';

const OCTET = 'application/octet-stream';

const ciphertextOf = async (url: string) => {
  const { promise, release } = acquireMedia(url);
  try {
    return await (await fetch(await promise)).blob();
  } finally {
    release();
  }
};

export const decryptedBlob = async (url: string, info: EncryptedFileInfo, type = OCTET) => decryptMedia(await ciphertextOf(url), info, type);

export const acquireDecryptedMedia = (url: string, info: EncryptedFileInfo, type = OCTET) => {
  let objectUrl: string | null = null;
  let released = false;
  const promise = decryptedBlob(url, info, type).then((blob) => {
    if (released) throw new Error('released');
    objectUrl = URL.createObjectURL(blob);
    return objectUrl;
  });
  const release = () => {
    released = true;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  };
  return { promise, release };
};

export const saveDecryptedFile = async (url: string, info: EncryptedFileInfo, fileName: string, signal?: AbortSignal) => {
  const blob = await decryptedBlob(url, info);
  if (signal?.aborted) return;
  const href = URL.createObjectURL(blob);
  try {
    saveBlob(href, fileName);
  } finally {
    URL.revokeObjectURL(href);
  }
};
