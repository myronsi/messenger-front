import { apiUrl } from '@/shared/api/config';
import { uploadCiphertext } from '@/shared/api/encryptedUpload';
import type { components } from '@/shared/api/generated/schema';
import { authFetch } from '@/shared/auth/session';
import { fileContent, UPLOAD_LIMITS } from '@/shared/e2eeMedia/content';
import { encryptMedia } from '@/shared/e2eeMedia/mediaCrypto';
import { encryptText } from '@/shared/lib/encryptedText';
import { prepareAv, type EncryptedPart, type Poster } from './encryptedAv';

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

const uploadPoster = async (poster: Poster, kind: 'video', signal?: AbortSignal): Promise<{ id: string; part: EncryptedPart }> => {
  const { ciphertext, info } = await encryptMedia(poster.blob);
  const attachment = await uploadCiphertext(ciphertext, { kind, part: 'thumbnail', signal });
  const partInfo = { mimetype: poster.blob.type, size: poster.blob.size, w: poster.w, h: poster.h };
  return { id: attachment.id, part: { file: { url: attachment.id, ...info }, info: partInfo } };
};

const fileOf = (formData: FormData) => formData.getAll('file').find((entry): entry is File => typeof entry !== 'string');

export const createEncryptedUpload = (chatId: string, memberIds: string[]): EncryptedUpload => async ({ url, formData, signal, onProgress }) => {
  const file = fileOf(formData);
  if (!file) throw new Error('no file to send');
  const voice = url.endsWith('/messages/vm');
  const av = await prepareAv(file, voice);
  const kind = av?.kind ?? 'file';
  if (file.size > UPLOAD_LIMITS[kind]) throw { status: 413, body: { code: 'file_too_large' } };
  if (signal?.aborted) throw cancelled();
  const { ciphertext, info } = await encryptMedia(file, (done) => onProgress?.((done / Math.max(1, file.size)) * ENCRYPT_SHARE));
  if (signal?.aborted) throw cancelled();
  const attachment = await uploadCiphertext(ciphertext, {
    kind, signal, onProgress: (percent) => onProgress?.(ENCRYPT_SHARE + (percent * UPLOAD_SHARE) / 100),
  });
  const thumbnail = av?.kind === 'video' && av.poster ? await uploadPoster(av.poster, av.kind, signal) : undefined;
  const source = { file: { url: attachment.id, ...info }, name: file.name || 'file', mimetype: file.type || 'application/octet-stream', size: file.size };
  const caption = voice ? '' : String(formData.get('caption') ?? '').trim();
  const content = av ? av.content(source, caption, thumbnail?.part) : fileContent(source, caption);
  const encrypted = await encryptText({ chatId, memberIds, body: content.body, content: { ...content } });
  if (encrypted.ciphertext.length > MAX_ENVELOPE) throw new ContentTooLarge();
  if (signal?.aborted) throw cancelled();
  const message: components['schemas']['SendMessageRequest'] = {
    client_temp_id: String(formData.get('client_temp_id') || crypto.randomUUID()), type: voice ? 'voice' : 'file', attachment_id: attachment.id,
    ...(thumbnail ? { attachment_parts: [thumbnail.id] } : {}), encrypted,
    reply_to: (formData.get('reply_to') as string | null) || null,
  };
  const response = await authFetch(apiUrl(`/chats/${chatId}/messages`), {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message),
  });
  if (!response.ok) throw { status: response.status, body: await response.json().catch(() => null) };
  onProgress?.(100);
  return await response.json() as unknown;
};
