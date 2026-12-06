import { EncryptionUnavailable } from '@/shared/lib/encryptedText';
import type { MediaContent, MediaKind } from './content';

export interface SealedItem {
  kind: MediaKind;
  content: MediaContent;
  parts: string[];
}

export interface SealItemOptions {
  importId?: string;
  signal?: AbortSignal;
}

export type SealItem = (file: File, voice: boolean, options: SealItemOptions) => Promise<SealedItem>;

let sealer: SealItem | null = null;

export const setItemSealer = (next: SealItem | null) => {
  sealer = next;
};

export const sealItem: SealItem = (file, voice, options) => (sealer ? sealer(file, voice, options) : Promise.reject(new EncryptionUnavailable()));
