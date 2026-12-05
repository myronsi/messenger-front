import { apiUrl } from '@/shared/api/config';
import { uploadCiphertext } from '@/shared/api/encryptedUpload';
import type { components } from '@/shared/api/generated/schema';
import { authFetch } from '@/shared/auth/session';
import { fileContent, UPLOAD_LIMITS } from '@/shared/e2eeMedia/content';
import { encryptMedia } from '@/shared/e2eeMedia/mediaCrypto';
import { encryptText } from '@/shared/lib/encryptedText';

export interface UploadRequest {
  url: string;
  formData: FormData;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}

export type EncryptedUpload = (request: UploadRequest) => Promise<unknown>;

export const MAX_ENVELOPE = 24 * 1024;
const ENCRYPT_SHARE = 10;
const UPLOAD_SHARE = 85;

export class ContentTooLarge extends Error {
  constructor() { super('The encrypted message is too large.'); }
}

const cancelled = () => new Error('Upload cancelled');

const fileOf = (formData: FormData) => formData.getAll('file').find((entry): entry is File => typeof entry !== 'string');

export const createEncryptedUpload = (chatId: string, memberIds: string[]): EncryptedUpload => async ({ formData, signal, onProgress }) => {
  const file = fileOf(formData);
  if (!file) throw new Error('no file to send');
  if (file.size > UPLOAD_LIMITS.file) throw { status: 413, body: { code: 'file_too_large' } };
  const { ciphertext, info } = await encryptMedia(file, (done) => onProgress?.((done / Math.max(1, file.size)) * ENCRYPT_SHARE));
  if (signal?.aborted) throw cancelled();
  const attachment = await uploadCiphertext(ciphertext, {
    kind: 'file', signal, onProgress: (percent) => onProgress?.(ENCRYPT_SHARE + (percent * UPLOAD_SHARE) / 100),
  });
  const content = fileContent({
    file: { url: attachment.id, ...info }, name: file.name || 'file', mimetype: file.type || 'application/octet-stream', size: file.size,
  }, String(formData.get('caption') ?? '').trim());
  const { envelope: encrypted, frankingCommitment } = await encryptText({ chatId, memberIds, body: content.body, content: { ...content } });
  if (encrypted.ciphertext.length > MAX_ENVELOPE) throw new ContentTooLarge();
  if (signal?.aborted) throw cancelled();
  const message: components['schemas']['SendMessageRequest'] = {
    client_temp_id: String(formData.get('client_temp_id') || crypto.randomUUID()), type: 'file', attachment_id: attachment.id, encrypted, franking_commitment: frankingCommitment,
    reply_to: (formData.get('reply_to') as string | null) || null,
  };
  const response = await authFetch(apiUrl(`/chats/${chatId}/messages`), {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message),
  });
  if (!response.ok) throw { status: response.status, body: await response.json().catch(() => null) };
  onProgress?.(100);
  return await response.json() as unknown;
};
