import { apiUrl } from '@/shared/api/config';
import { uploadCiphertext } from '@/shared/api/encryptedUpload';
import type { components } from '@/shared/api/generated/schema';
import { authFetch } from '@/shared/auth/session';
import { UPLOAD_LIMITS } from '@/shared/e2eeMedia/content';
import { encryptMedia } from '@/shared/e2eeMedia/mediaCrypto';
import { encryptText } from '@/shared/lib/encryptedText';
import { prepareAv } from './encryptedAv';
import { fileItem, type EncryptedItem, type UploadedParts } from './encryptedItem';
import { whileSecuring } from './securingStatus';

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

const uploadParts = async (item: EncryptedItem, signal?: AbortSignal) => {
  const uploaded = await Promise.all(item.parts.map(async ({ part, blob, w, h }) => {
    const { ciphertext, info } = await encryptMedia(blob);
    const attachment = await uploadCiphertext(ciphertext, { kind: item.kind, part, signal });
    return { id: attachment.id, part, value: { file: { url: attachment.id, ...info }, info: { mimetype: blob.type, size: blob.size, w, h } } };
  }));
  const parts: UploadedParts = Object.fromEntries(uploaded.map(({ part, value }) => [part, value]));
  return { ids: uploaded.map(({ id }) => id), parts };
};

const fileOf = (formData: FormData) => formData.getAll('file').find((entry): entry is File => typeof entry !== 'string');

type MemberIds = string[] | (() => Promise<string[]>);

export const createEncryptedUpload = (chatId: string, members: MemberIds): EncryptedUpload => async ({ url, formData, signal, onProgress }) => {
  const file = fileOf(formData);
  if (!file) throw new Error('no file to send');
  const voice = url.endsWith('/messages/vm');
  const item = (await prepareAv(file, voice)) ?? fileItem;
  const { kind } = item;
  if (file.size > UPLOAD_LIMITS[kind]) throw { status: 413, body: { code: 'file_too_large' } };
  if (signal?.aborted) throw cancelled();
  const { ciphertext, info } = await encryptMedia(file, (done) => onProgress?.((done / Math.max(1, file.size)) * ENCRYPT_SHARE));
  if (signal?.aborted) throw cancelled();
  const attachment = await uploadCiphertext(ciphertext, {
    kind, signal, onProgress: (percent) => onProgress?.(ENCRYPT_SHARE + (percent * UPLOAD_SHARE) / 100),
  });
  const parts = await uploadParts(item, signal);
  const source = { file: { url: attachment.id, ...info }, name: file.name || 'file', mimetype: file.type || 'application/octet-stream', size: file.size };
  const caption = voice ? '' : String(formData.get('caption') ?? '').trim();
  const content = item.content(source, caption, parts.parts);
  const memberIds = typeof members === 'function' ? await members() : members;
  const { envelope: encrypted, frankingCommitment } = await whileSecuring(
    chatId, memberIds.length, () => encryptText({ chatId, memberIds, body: content.body, content: { ...content } }),
  );
  if (encrypted.ciphertext.length > MAX_ENVELOPE) throw new ContentTooLarge();
  if (signal?.aborted) throw cancelled();
  const message: components['schemas']['SendMessageRequest'] = {
    client_temp_id: String(formData.get('client_temp_id') || crypto.randomUUID()), type: voice ? 'voice' : 'file', attachment_id: attachment.id,
    ...(parts.ids.length ? { attachment_parts: parts.ids } : {}), encrypted, franking_commitment: frankingCommitment,
    reply_to: (formData.get('reply_to') as string | null) || null,
  };
  const response = await authFetch(apiUrl(`/chats/${chatId}/messages`), {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message),
  });
  if (!response.ok) throw { status: response.status, body: await response.json().catch(() => null) };
  onProgress?.(100);
  return await response.json() as unknown;
};
