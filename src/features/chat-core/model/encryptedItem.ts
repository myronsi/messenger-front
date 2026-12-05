import { fileContent, type FileSource, type MediaContent, type MediaKind, type PartInfo } from '@/shared/e2eeMedia/content';
import type { EncryptedFile } from '@/shared/e2eeMedia/encryptedFile';
import type { DeclaredAttachment } from '@/shared/e2eeMedia/parseContent';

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
}

export const fileItem: EncryptedItem = { kind: 'file', parts: [], content: (source, caption) => fileContent(source, caption) };
