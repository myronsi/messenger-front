import { apiUrl } from '@/shared/api/config';
import type { components } from '@/shared/api/generated/schema';
import { acquireMedia } from '@/shared/api/mediaCache';
import { uploadWithProgress } from '@/shared/api/uploadWithProgress';
import { authFetch } from '@/shared/auth/session';
import { decryptedBlob } from '@/shared/e2eeMedia/decryptedMedia';
import { sealPoll } from '@/shared/e2eePolls';
import { encryptText, readEnvelope } from '@/shared/lib/encryptedText';
import { resolveMediaUrl } from '@/shared/lib/resolveMediaUrl';
import { groupMemberIds } from '@/entities/group';
import { envelopeOf } from '@/entities/message';
import type { AppForwardDeps, ForwardSource, TransferOptions, UploadedMedia } from './appForward';

type Attachment = components['schemas']['Attachment'];

export type ForwardMediaUpload = (file: File, voice: boolean, options: TransferOptions) => Promise<UploadedMedia>;

let mediaUpload: ForwardMediaUpload | undefined;

export const setForwardMediaUpload = (upload: ForwardMediaUpload | undefined) => {
  mediaUpload = upload;
};

const blobOf = async (url: string) => {
  const { promise, release } = acquireMedia(url);
  try {
    return await (await fetch(await promise)).blob();
  } finally {
    release();
  }
};

const attachmentUrl = ({ message }: ForwardSource, attachmentId: string) => {
  if (!message.content || typeof message.content === 'string') return null;
  const found = (message.content.album ?? [message.content]).find((item) => String(item.attachment_id) === attachmentId);
  return found?.file_url ? resolveMediaUrl(found.file_url) : null;
};

const read: AppForwardDeps['read'] = async ({ chatId, message }) => {
  const envelope = envelopeOf({ ...message, chat_id: message.chat_id ?? chatId });
  if (!envelope) return null;
  const result = await readEnvelope(envelope);
  return result.kind === 'text' ? { body: result.text, ...(result.content ? { content: result.content } : {}) } : null;
};

const send: AppForwardDeps['send'] = async (chatId, request, signal) => {
  const response = await authFetch(apiUrl(`/chats/${chatId}/messages`), {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
  });
  if (!response.ok) throw { status: response.status, body: await response.json().catch(() => null) };
};

const uploadPlain: AppForwardDeps['uploadPlain'] = async (blob, { kind, name, signal, onProgress }) => {
  const formData = new FormData();
  formData.set('file', new File([blob], name, { type: blob.type || 'application/octet-stream' }));
  formData.set('purpose', 'message');
  formData.set('kind', kind);
  const attachment = await uploadWithProgress<Attachment>({ url: apiUrl('/attachments'), formData, signal, onProgress });
  return attachment.id;
};

export const appForwardDeps = (): AppForwardDeps => ({
  read,
  encrypt: async (chatId, memberIds, body, content) => encryptText({ chatId, memberIds, body, ...(content ? { content } : {}) }),
  sealPoll: async (create) => {
    const { content, sealedPoll } = await sealPoll(create);
    return { content: { ...content }, sealedPoll };
  },
  attachmentUrl,
  plainBlob: (url) => blobOf(resolveMediaUrl(url)),
  decryptedBlob: (url, file, mimetype) => decryptedBlob(url, file, mimetype),
  uploadPlain,
  ...(mediaUpload ? { uploadEncrypted: mediaUpload } : {}),
  send,
  groupMembers: groupMemberIds,
});
