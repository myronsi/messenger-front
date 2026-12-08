import type { EntityId } from '@/shared/api/entityId';
import type { components } from '@/shared/api/generated/schema';
import { albumContent, type EncryptedMediaContent, type MediaContent, type MediaKind } from '@/shared/e2eeMedia/content';
import { mediaItems } from '@/shared/e2eeMedia/parseContent';
import type { EncryptedFile } from '@/shared/e2eeMedia/encryptedFile';
import { parsePollContent, POLL_MSGTYPE, type SealedPollCreate } from '@/shared/e2eePolls';
import type { Message, MessageAttachment } from '@/entities/message';

type SendRequest = components['schemas']['SendMessageRequest'];
type PollCreate = components['schemas']['PollCreate'];
type Envelope = components['schemas']['E2EEEnvelope'];

export interface ForwardChat {
  id: EntityId;
  encrypted: boolean;
  memberIds: string[];
  group?: boolean;
}

export interface ForwardSource {
  chatId: EntityId;
  message: Message;
}

export interface UploadedMedia {
  kind: MediaKind;
  content: MediaContent;
  parts: string[];
}

export interface TransferOptions {
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}

export interface ForwardOptions extends TransferOptions {
  requestId: string;
}

export interface AppForwardDeps {
  read(source: ForwardSource): Promise<{ body: string; content?: Record<string, unknown> } | null>;
  encrypt(chatId: string, memberIds: string[], body: string, content?: Record<string, unknown>): Promise<{ envelope: Envelope; frankingCommitment: string }>;
  sealPoll(create: PollCreate): Promise<{ content: Record<string, unknown> & { body: string }; sealedPoll: SealedPollCreate }>;
  attachmentUrl(source: ForwardSource, attachmentId: string): string | null;
  plainBlob(url: string, signal?: AbortSignal): Promise<Blob>;
  decryptedBlob(url: string, file: EncryptedFile, mimetype: string): Promise<Blob>;
  uploadPlain(blob: Blob, upload: { kind: MediaKind; name: string } & TransferOptions): Promise<string>;
  uploadEncrypted?: (file: File, voice: boolean, options: TransferOptions) => Promise<UploadedMedia>;
  send(chatId: string, request: SendRequest, signal?: AbortSignal): Promise<void>;
  groupMembers?: (chatId: string) => Promise<string[]>;
}

export type ForwardPayload =
  | { kind: 'text'; body: string }
  | { kind: 'sealed-media'; content: EncryptedMediaContent }
  | { kind: 'plain-media'; caption: string; voice: boolean; items: MessageAttachment[] }
  | { kind: 'poll'; create: PollCreate }
  | { kind: 'unsupported' };

export class ForwardNotPossible extends Error {
  constructor(readonly reason: 'unreadable' | 'unsupported' | 'poll') { super(`forward not possible: ${reason}`); }
}

export class ForwardCancelled extends Error {
  constructor() { super('Forward cancelled'); }
}

export const needsApp = (source: ForwardSource, target: Pick<ForwardChat, 'encrypted'>) => !!source.message.encrypted || target.encrypted;

export const forwardRequestId = (sourceId: EntityId, targetId: EntityId, nonce: string) => `fwd-${sourceId}-${targetId}-${nonce}`;

const newNonce = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (byte) => byte.toString(16).padStart(2, '0')).join('');

export const forwardRequestIds = (nonce: () => string = newNonce) => {
  const nonces = new Map<string, string>();
  const keyOf = (sourceId: EntityId, targetId: EntityId) => `${sourceId}:${targetId}`;
  return {
    of(sourceId: EntityId, targetId: EntityId) {
      const key = keyOf(sourceId, targetId);
      const known = nonces.get(key) ?? nonce();
      nonces.set(key, known);
      return forwardRequestId(sourceId, targetId, known);
    },
    sent(sourceId: EntityId, targetId: EntityId) {
      nonces.delete(keyOf(sourceId, targetId));
    },
  };
};

export type ForwardRequestIds = ReturnType<typeof forwardRequestIds>;

const sharedResult = <T,>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>) => {
  const known = cache.get(key);
  if (known) return known;
  const started = load();
  cache.set(key, started);
  started.catch(() => {
    if (cache.get(key) === started) cache.delete(key);
  });
  return started;
};

export const withSharedDownloads = (deps: AppForwardDeps): AppForwardDeps => {
  const plain = new Map<string, Promise<Blob>>();
  const decrypted = new Map<string, Promise<Blob>>();
  return {
    ...deps,
    plainBlob: (url, signal) => sharedResult(plain, url, () => deps.plainBlob(url, signal)),
    decryptedBlob: (url, file, mimetype) => sharedResult(decrypted, url, () => deps.decryptedBlob(url, file, mimetype)),
  };
};

const MEDIA_MSGTYPES = new Set(['m.image', 'm.video', 'm.audio', 'm.file', 'io.messenger.album']);
const isMediaContent = (content: Record<string, unknown> | undefined): content is Record<string, unknown> & EncryptedMediaContent => (
  !!content && MEDIA_MSGTYPES.has(String(content.msgtype))
);

const pollOf = (create: Pick<PollCreate, 'question' | 'options' | 'multiple_answers' | 'anonymous'>): PollCreate => ({
  question: create.question, options: [...create.options], multiple_answers: create.multiple_answers, anonymous: create.anonymous,
});

const isVoice = (item: MessageAttachment) => item.kind === 'voice' || item.file_type === 'voice';

export const forwardPayload = async (source: ForwardSource, deps: Pick<AppForwardDeps, 'read'>): Promise<ForwardPayload> => {
  const { message } = source;
  if (message.sticker || message.contact || message.location || message.is_system || message.system_event) return { kind: 'unsupported' };
  if (message.encrypted) {
    const read = await deps.read(source);
    if (!read) throw new ForwardNotPossible('unreadable');
    const poll = read.content?.msgtype === POLL_MSGTYPE ? parsePollContent(read.content) : null;
    if (poll) return { kind: 'poll', create: pollOf(poll) };
    if (isMediaContent(read.content)) return { kind: 'sealed-media', content: read.content };
    if (read.content && read.content.msgtype !== 'm.text') return { kind: 'unsupported' };
    return { kind: 'text', body: read.body };
  }
  if (message.poll) {
    return { kind: 'poll', create: pollOf({ ...message.poll, options: message.poll.options.map((option) => option.text) }) };
  }
  if (typeof message.content === 'string') return { kind: 'text', body: message.content };
  const items = (message.content.album?.length ? message.content.album : [message.content]).filter((item) => !item.part);
  if (!items.length) return { kind: 'unsupported' };
  return { kind: 'plain-media', caption: message.content.caption ?? '', voice: items.length === 1 && isVoice(items[0]), items };
};

const filesOf = (content: EncryptedMediaContent) => {
  const items = mediaItems(content);
  const main = items.map((item) => item.file.url);
  const parts = items.flatMap((item) => [item.info.thumbnail_file?.url, item.info['io.messenger.display_file']?.url]
    .filter((url): url is string => !!url));
  return { main, parts };
};

const isVoiceContent = (content: EncryptedMediaContent) => content.msgtype === 'm.audio' && content['io.messenger.voice'] === true;

const kindOfContent = (item: MediaContent): MediaKind => {
  if (item.msgtype === 'm.image') return 'image';
  if (item.msgtype === 'm.video') return 'video';
  if (item.msgtype === 'm.audio') return item['io.messenger.voice'] ? 'voice' : 'audio';
  return 'file';
};

const attachmentsOf = (ids: string[]): Pick<SendRequest, 'attachment_id' | 'attachment_ids'> => (
  ids.length > 1 ? { attachment_ids: ids } : { attachment_id: ids[0] }
);

const checkAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new ForwardCancelled();
};

const shares = (count: number, onProgress?: (percent: number) => void) => (index: number) => (percent: number) => (
  onProgress?.(((index + percent / 100) / Math.max(1, count)) * 100)
);

const sealedSend = async (
  deps: AppForwardDeps, source: ForwardSource, target: ForwardChat, base: Pick<SendRequest, 'client_temp_id'>, body: string,
  content: Record<string, unknown> | undefined, rest: Partial<SendRequest>,
): Promise<SendRequest> => {
  const { envelope, frankingCommitment } = await deps.encrypt(String(target.id), target.memberIds, body, content ? { ...content } : undefined);
  return {
    ...base, type: 'text', ...rest, encrypted: envelope, franking_commitment: frankingCommitment,
    forwarded_from: { chat_id: String(source.chatId), message_id: String(source.message.id) },
  };
};

const toEncrypted = async (
  deps: AppForwardDeps, source: ForwardSource, target: ForwardChat, payload: ForwardPayload, options: ForwardOptions,
): Promise<SendRequest> => {
  const base = { client_temp_id: options.requestId };
  if (payload.kind === 'text') return sealedSend(deps, source, target, base, payload.body, undefined, {});
  if (payload.kind === 'poll') {
    const { content, sealedPoll } = await deps.sealPoll(payload.create);
    const { envelope, frankingCommitment } = await deps.encrypt(String(target.id), target.memberIds, content.body, { ...content });
    return { ...base, type: 'poll', encrypted: envelope, franking_commitment: frankingCommitment, sealed_poll: sealedPoll };
  }
  if (payload.kind === 'sealed-media') {
    const { main, parts } = filesOf(payload.content);
    return sealedSend(deps, source, target, base, payload.content.body, { ...payload.content }, {
      type: isVoiceContent(payload.content) ? 'voice' : 'file', ...attachmentsOf(main), ...(parts.length ? { attachment_parts: parts } : {}),
    });
  }
  if (payload.kind !== 'plain-media' || !deps.uploadEncrypted) throw new ForwardNotPossible('unsupported');
  const progress = shares(payload.items.length, options.onProgress);
  const uploaded: UploadedMedia[] = [];
  for (const [index, item] of payload.items.entries()) {
    const blob = await deps.plainBlob(item.file_url, options.signal);
    checkAborted(options.signal);
    const file = new File([blob], item.file_name || 'file', { type: item.file_type && item.file_type.includes('/') ? item.file_type : blob.type });
    uploaded.push(await deps.uploadEncrypted(file, payload.voice, { signal: options.signal, onProgress: progress(index) }));
    checkAborted(options.signal);
  }
  const content: EncryptedMediaContent = uploaded.length > 1
    ? albumContent(uploaded.map((item) => item.content), payload.caption)
    : { ...uploaded[0].content, body: payload.caption };
  const ids = uploaded.map((item) => item.content.file.url);
  const parts = uploaded.flatMap((item) => item.parts);
  return sealedSend(deps, source, target, base, content.body, { ...content }, {
    type: payload.voice ? 'voice' : 'file', ...attachmentsOf(ids), ...(parts.length ? { attachment_parts: parts } : {}),
  });
};

const toPlain = async (
  deps: AppForwardDeps, source: ForwardSource, target: ForwardChat, payload: ForwardPayload, options: ForwardOptions,
): Promise<SendRequest> => {
  const base = { client_temp_id: options.requestId };
  if (payload.kind === 'text') return { ...base, type: 'text', content: payload.body };
  if (payload.kind === 'poll') return { ...base, type: 'poll', poll: payload.create };
  if (payload.kind !== 'sealed-media') throw new ForwardNotPossible('unsupported');
  const items = mediaItems(payload.content);
  const progress = shares(items.length, options.onProgress);
  const ids: string[] = [];
  for (const [index, item] of items.entries()) {
    const url = deps.attachmentUrl(source, item.file.url);
    if (!url) throw new ForwardNotPossible('unreadable');
    const blob = await deps.decryptedBlob(url, item.file, item.info.mimetype);
    checkAborted(options.signal);
    const name = item.info['io.messenger.filename'] || 'file';
    ids.push(await deps.uploadPlain(blob, { kind: kindOfContent(item), name, signal: options.signal, onProgress: progress(index) }));
    checkAborted(options.signal);
  }
  return {
    ...base, type: isVoiceContent(payload.content) ? 'voice' : 'file', ...attachmentsOf(ids),
    ...(payload.content.body ? { content: payload.content.body } : {}),
  };
};

const withMembers = async (deps: AppForwardDeps, target: ForwardChat): Promise<ForwardChat> => {
  if (!target.encrypted || !target.group) return target;
  if (!deps.groupMembers) throw new ForwardNotPossible('unsupported');
  return { ...target, memberIds: await deps.groupMembers(String(target.id)) };
};

export const forwardByApp = async (
  deps: AppForwardDeps, source: ForwardSource, target: ForwardChat, payload: ForwardPayload, options: ForwardOptions,
) => {
  if (payload.kind === 'unsupported') throw new ForwardNotPossible('unsupported');
  checkAborted(options.signal);
  const chat = await withMembers(deps, target);
  const request = chat.encrypted
    ? await toEncrypted(deps, source, chat, payload, options)
    : await toPlain(deps, source, chat, payload, options);
  checkAborted(options.signal);
  await deps.send(String(target.id), request, options.signal);
  options.onProgress?.(100);
};
