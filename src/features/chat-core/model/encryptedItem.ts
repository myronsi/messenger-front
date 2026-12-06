import { uploadCiphertext } from '@/shared/api/encryptedUpload';
import { fileContent, UPLOAD_LIMITS, type FileSource, type MediaContent, type MediaKind, type PartInfo } from '@/shared/e2eeMedia/content';
import type { EncryptedFile } from '@/shared/e2eeMedia/encryptedFile';
import { encryptMedia } from '@/shared/e2eeMedia/mediaCrypto';
import type { DeclaredAttachment } from '@/shared/e2eeMedia/parseContent';
import type { Drawing } from '@/shared/ui/drawing/model';

export type ItemPart = NonNullable<DeclaredAttachment['part']>;

export interface PartBlob {
  part: ItemPart;
  blob: Blob;
  w: number;
  h: number;
}

export interface EncryptedPart {
  file: EncryptedFile;
  info: PartInfo;
}

export type UploadedParts = Partial<Record<ItemPart, EncryptedPart>>;

export interface EncryptedItem {
  kind: MediaKind;
  parts: PartBlob[];
  content: (source: FileSource, caption: string, parts: UploadedParts) => MediaContent;
  original?: File;
}

export const fileItem: EncryptedItem = { kind: 'file', parts: [], content: (source, caption) => fileContent(source, caption) };

export interface UploadedItem {
  kind: MediaKind;
  content: MediaContent;
  parts: string[];
}

export interface ItemOptions {
  signal?: AbortSignal;
  importId?: string;
  onProgress?: (percent: number) => void;
  drawing?: Drawing;
}

export const ITEM_PROGRESS = 95;
const ENCRYPT_SHARE = 10;
const UPLOAD_SHARE = 85;

export const cancelled = () => new Error('Upload cancelled');

export const uploadItem = async (picked: File, item: EncryptedItem, { signal, importId, onProgress }: ItemOptions): Promise<UploadedItem> => {
  const file = item.original ?? picked;
  if (file.size > UPLOAD_LIMITS[item.kind]) throw { status: 413, body: { code: 'file_too_large' } };
  if (signal?.aborted) throw cancelled();
  const total = Math.max(1, item.parts.reduce((sum, { blob }) => sum + blob.size, file.size));
  let done = 0;
  const send = async (blob: Blob, part?: ItemPart): Promise<EncryptedFile> => {
    const report = (percent: number) => onProgress?.((done / total) * ITEM_PROGRESS + percent * (blob.size / total));
    const { ciphertext, info } = await encryptMedia(blob, (bytes) => report((bytes / Math.max(1, blob.size)) * ENCRYPT_SHARE));
    if (signal?.aborted) throw cancelled();
    const attachment = await uploadCiphertext(ciphertext, {
      kind: item.kind, ...(part ? { part } : {}), ...(importId ? { importId } : {}), signal,
      onProgress: (percent) => report(ENCRYPT_SHARE + (percent * UPLOAD_SHARE) / 100),
    });
    done += blob.size;
    return { url: attachment.id, ...info };
  };
  const main = await send(file);
  const uploaded: UploadedParts = {};
  for (const { part, blob, w, h } of item.parts) {
    uploaded[part] = { file: await send(blob, part), info: { mimetype: blob.type, size: blob.size, w, h } };
  }
  const source = { file: main, name: file.name || 'file', mimetype: file.type || 'application/octet-stream', size: file.size };
  return { kind: item.kind, content: item.content(source, '', uploaded), parts: item.parts.flatMap(({ part }) => uploaded[part]?.file.url ?? []) };
};
