import { apiUrl } from '@/shared/api/config';
import type { components } from '@/shared/api/generated/schema';
import { authFetch } from '@/shared/auth/session';
import { albumContent, type EncryptedMediaContent } from '@/shared/e2eeMedia/content';
import { setItemSealer } from '@/shared/e2eeMedia/itemSealer';
import { encryptText } from '@/shared/lib/encryptedText';
import { drawnFileName, flattenDrawing } from '@/shared/ui/drawing/flattenDrawing';
import type { Drawing } from '@/shared/ui/drawing/model';
import { prepareAv } from './encryptedAv';
import { isImageFile, prepareImageItem } from './encryptedImage';
import { cancelled, fileItem, ITEM_PROGRESS, uploadItem, type ItemOptions, type UploadedItem } from './encryptedItem';
import { whileSecuring } from './securingStatus';

export interface UploadRequest {
  url: string;
  formData: FormData;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}

export type EncryptedUpload = (request: UploadRequest) => Promise<unknown>;

export const MAX_ENVELOPE = 24 * 1024;
const PLAINTEXT_BUDGET = (MAX_ENVELOPE * 3) / 4 - 512;
const MIN_ITEM_BYTES = 400;
const ITEM_BYTES = 1400;
const VISUAL = new Set(['image', 'video']);

export class ContentTooLarge extends Error {
  constructor() { super('The encrypted message is too large.'); }
}

const filesOf = (formData: FormData) => formData.getAll('file').filter((entry): entry is File => typeof entry !== 'string');

const drawingsOf = (formData: FormData, count: number): (Drawing | undefined)[] => {
  let parsed: unknown = [];
  try {
    parsed = JSON.parse(String(formData.get('drawings') ?? '[]'));
  } catch {
    parsed = [];
  }
  return Array.from({ length: count }, (_, index) => (Array.isArray(parsed) && parsed[index] ? parsed[index] as Drawing : undefined));
};

const utf8Length = (text: string) => new TextEncoder().encode(text).length;

const withFlatDrawings = async (files: File[], drawings: (Drawing | undefined)[], caption: string) => {
  const vectors = drawings.reduce((sum, drawing) => sum + (drawing ? utf8Length(JSON.stringify(drawing)) : 0), 0);
  if (!vectors || files.length * ITEM_BYTES + utf8Length(caption) + vectors <= PLAINTEXT_BUDGET) return { files, drawings };
  const flat = await Promise.all(files.map(async (file, index) => {
    const drawing = drawings[index];
    return drawing?.items.length ? new File([await flattenDrawing(file, drawing)], drawnFileName(file.name), { type: 'image/png' }) : file;
  }));
  return { files: flat, drawings: files.map(() => undefined) };
};

const prepareItem = async (file: File, voice: boolean, drawing?: Drawing) => (
  (await prepareAv(file, voice)) ?? (isImageFile(file) ? await prepareImageItem(file, drawing) : null) ?? fileItem
);

export const encryptItem = async (file: File, voice: boolean, options: ItemOptions): Promise<UploadedItem> => (
  uploadItem(file, await prepareItem(file, voice, options.drawing), options)
);

export const registerItemSealer = () => {
  setItemSealer(encryptItem);
  return () => setItemSealer(null);
};

const groupsOf = (items: UploadedItem[]) => {
  if (items.length === 1) return [items];
  const visual = items.filter((item) => VISUAL.has(item.kind));
  return [...(visual.length ? [visual] : []), ...items.filter((item) => !VISUAL.has(item.kind)).map((item) => [item])];
};

const contentOf = (group: UploadedItem[], caption: string): EncryptedMediaContent => (
  group.length > 1 ? albumContent(group.map((item) => item.content), caption) : { ...group[0].content, body: caption }
);

interface Post { chatId: string; memberIds: string[]; clientTempId: string; replyTo: string | null; signal?: AbortSignal }

const post = async ({ chatId, memberIds, clientTempId, replyTo, signal }: Post, group: UploadedItem[], caption: string) => {
  const content = contentOf(group, caption);
  const { envelope: encrypted, frankingCommitment } = await whileSecuring(
    chatId, memberIds.length, () => encryptText({ chatId, memberIds, body: content.body, content: { ...content } }),
  );
  if (encrypted.ciphertext.length > MAX_ENVELOPE) throw new ContentTooLarge();
  if (signal?.aborted) throw cancelled();
  const ids = group.map((item) => item.content.file.url);
  const parts = group.flatMap((item) => item.parts);
  const message: components['schemas']['SendMessageRequest'] = {
    client_temp_id: clientTempId, type: group[0].kind === 'voice' ? 'voice' : 'file',
    ...(ids.length > 1 ? { attachment_ids: ids } : { attachment_id: ids[0] }), ...(parts.length ? { attachment_parts: parts } : {}),
    encrypted, franking_commitment: frankingCommitment, reply_to: replyTo,
  };
  const response = await authFetch(apiUrl(`/chats/${chatId}/messages`), {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message),
  });
  if (!response.ok) throw { status: response.status, body: await response.json().catch(() => null) };
  return await response.json() as unknown;
};

type MemberIds = string[] | (() => Promise<string[]>);

export const createEncryptedUpload = (chatId: string, members: MemberIds): EncryptedUpload => async ({ url, formData, signal, onProgress }) => {
  const selected = filesOf(formData);
  if (!selected.length) throw new Error('no file to send');
  const voice = url.endsWith('/messages/vm');
  const caption = voice ? '' : String(formData.get('caption') ?? '').trim();
  if (utf8Length(caption) + selected.length * MIN_ITEM_BYTES > PLAINTEXT_BUDGET) throw new ContentTooLarge();
  const { files, drawings } = await withFlatDrawings(selected, drawingsOf(formData, selected.length), caption);
  const total = Math.max(1, files.reduce((sum, file) => sum + file.size, 0));
  const items: UploadedItem[] = [];
  let done = 0;
  for (const [index, file] of files.entries()) {
    const base = (done / total) * ITEM_PROGRESS;
    const share = file.size / total;
    items.push(await encryptItem(file, voice, { signal, drawing: drawings[index], onProgress: (percent) => onProgress?.(base + share * percent) }));
    done += file.size;
    if (signal?.aborted) throw cancelled();
  }
  const memberIds = typeof members === 'function' ? await members() : members;
  const target = { chatId, memberIds, replyTo: (formData.get('reply_to') as string | null) || null, signal };
  const [first, ...others] = groupsOf(items);
  const created = await post({ ...target, clientTempId: String(formData.get('client_temp_id') || crypto.randomUUID()) }, first, caption);
  for (const group of others) await post({ ...target, clientTempId: crypto.randomUUID(), replyTo: null }, group, '');
  onProgress?.(100);
  return created;
};
