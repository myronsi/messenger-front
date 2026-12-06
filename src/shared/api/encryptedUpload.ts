import { apiUrl } from './config';
import type { components } from './generated/schema';
import { RESUMABLE_FROM, resumableUpload } from './resumableUpload';
import { uploadWithProgress } from './uploadWithProgress';

type Attachment = components['schemas']['Attachment'];

export type DeclaredKind = 'image' | 'video' | 'audio' | 'voice' | 'file';
export type AttachmentPart = components['schemas']['AttachmentPart'];

export interface CiphertextUpload {
  kind: DeclaredKind;
  part?: AttachmentPart;
  importId?: string;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

export const uploadCiphertext = async (ciphertext: Blob, { kind, part, importId, onProgress, signal }: CiphertextUpload): Promise<Attachment> => {
  const file = new File([ciphertext], 'file', { type: 'application/octet-stream' });
  if (file.size > RESUMABLE_FROM) return resumableUpload(file, { kind, part, importId, encrypted: true, onProgress, signal });
  const formData = new FormData();
  formData.set('file', file);
  formData.set('purpose', 'message');
  formData.set('kind', kind);
  formData.set('encrypted', 'true');
  if (part) formData.set('part', part);
  const url = apiUrl(importId ? `/attachments?import_id=${encodeURIComponent(importId)}` : '/attachments');
  return uploadWithProgress<Attachment>({ url, formData, onProgress, signal });
};
