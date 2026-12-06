import type { EntityId } from '@/shared/api/entityId';
import type { SealedItem } from '@/shared/e2eeMedia/itemSealer';
import { encryptText } from '@/shared/lib/encryptedText';
import { importHeaderContent } from '@/shared/lib/importHeader';
import type { ImportedMessage, SenderAssignment, StartImportRequest } from '../api/importTypes';
import { importedMessage, startRequest, type BuildContext } from './importRequest';
import type { ParsedChat, ParsedMessage } from './types';

export const IMPORT_BATCH_BYTES = 900_000;
const HEADER_NAME_BYTES = 14_000;
const HEADER_TEXT = 2_000;

export interface SealedKeys {
  senders: Record<string, string>;
  header: string;
}

export interface Sealing {
  chatId: string;
  memberIds: string[];
  keys: SealedKeys;
}

export interface SealContext extends BuildContext {
  importId: EntityId;
  items: ReadonlyMap<string, SealedItem>;
}

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const randomSenderKey = () => base64url(crypto.getRandomValues(new Uint8Array(16)));

export const createSealedKeys = (chat: ParsedChat, assignments: Record<string, SenderAssignment>): SealedKeys => {
  const senders = Object.fromEntries(chat.senders.map((sender) => [sender.key, randomSenderKey()]));
  const me = chat.senders.find((sender) => assignments[sender.key] === 'me');
  return { senders, header: me ? senders[me.key] : randomSenderKey() };
};

export const sealedStartRequest = (chat: ParsedChat, assignments: Record<string, SenderAssignment>, keys: SealedKeys): StartImportRequest => {
  const plain = startRequest(chat, assignments);
  const senders = plain.senders.map(({ key, name: _name, message_count: count, ...assigned }) => ({
    ...assigned, key: keys.senders[key], message_count: keys.senders[key] === keys.header ? count + 1 : count,
  }));
  const own = senders.some((sender) => sender.key === keys.header) ? [] : [{ key: keys.header, message_count: 1, me: true }];
  return { ...plain, message_count: plain.message_count + 1, senders: [...senders, ...own] };
};

const utf8Length = (text: string) => new TextEncoder().encode(text).length;

export const headerNames = (chat: ParsedChat, keys: SealedKeys) => {
  for (const length of [128, 64, 32, 16, 8]) {
    const names = Object.fromEntries(chat.senders.map((sender) => [keys.senders[sender.key], [...sender.name].slice(0, length).join('') || '?']));
    if (utf8Length(JSON.stringify(names)) <= HEADER_NAME_BYTES || length === 8) return names;
  }
  return {};
};

export const sealedChat = (chat: ParsedChat, keys: SealedKeys, headerText: string): ParsedChat => ({
  ...chat,
  messages: [
    {
      index: 0, senderKey: keys.header, originalAt: chat.firstAt ?? new Date(0).toISOString(),
      text: headerText.length > HEADER_TEXT ? `${headerText.slice(0, HEADER_TEXT - 1)}…` : headerText, header: headerNames(chat, keys),
    },
    ...chat.messages.map((message): ParsedMessage => ({
      ...message,
      index: message.index + 1,
      senderKey: (message.senderKey === null ? undefined : keys.senders[message.senderKey]) ?? keys.header,
      ...(message.replyToIndex === undefined ? {} : { replyToIndex: message.replyToIndex + 1 }),
    })),
  ],
});

export const envelopeBytes = ({ encrypted, franking_commitment: commitment }: ImportedMessage) => (encrypted
  ? encrypted.ciphertext.length + encrypted.session_id.length + encrypted.sender_key.length + (commitment?.length ?? 0)
  : 0);

export const createSealer = (sealing: Sealing) => {
  const sealed = new Map<number, ImportedMessage>();
  let budget = IMPORT_BATCH_BYTES;
  const encrypt = async (body: string, content?: Record<string, unknown>) => {
    const { envelope, frankingCommitment } = await encryptText({
      chatId: sealing.chatId, memberIds: sealing.memberIds, body, ...(content ? { content } : {}), keepOwn: false,
    });
    return { encrypted: envelope, franking_commitment: frankingCommitment };
  };

  const seal = async (message: ParsedMessage, context: SealContext): Promise<ImportedMessage> => {
    const plain = importedMessage(message, context);
    const base = {
      index: plain.index, sender_key: message.senderKey ?? sealing.keys.header, original_at: plain.original_at,
      ...(plain.reply_to_index === undefined ? {} : { reply_to_index: plain.reply_to_index }),
    };
    if (message.header) {
      const content = importHeaderContent({ importId: String(context.importId), senders: message.header }, message.text);
      return { ...base, type: 'text', ...await encrypt(message.text, content) };
    }
    const item = message.attachment && (plain.type === 'file' || plain.type === 'voice') ? context.items.get(message.attachment.path) : undefined;
    if (item && plain.attachment_ids) {
      const caption = plain.content ?? '';
      return {
        ...base, type: plain.type, attachment_ids: plain.attachment_ids, ...(item.parts.length ? { attachment_parts: item.parts } : {}),
        ...await encrypt(caption, { ...item.content, body: caption }),
      };
    }
    return { ...base, type: 'text', ...await encrypt(plain.content ?? '') };
  };

  const batch = async (messages: readonly ParsedMessage[], context: SealContext) => {
    const out: ImportedMessage[] = [];
    let bytes = 0;
    for (const message of messages) {
      const next = sealed.get(message.index) ?? await seal(message, context);
      sealed.set(message.index, next);
      const size = envelopeBytes(next);
      if (out.length && bytes + size > budget) break;
      out.push(next);
      bytes += size;
    }
    return out;
  };

  const accepted = (nextIndex: number) => {
    for (const index of sealed.keys()) if (index < nextIndex) sealed.delete(index);
    budget = IMPORT_BATCH_BYTES;
  };

  const shrink = (sent: readonly ImportedMessage[]) => {
    if (sent.length < 2) return false;
    budget = Math.max(1, Math.floor(sent.reduce((sum, message) => sum + envelopeBytes(message), 0) / 2));
    return true;
  };

  return { batch, accepted, shrink };
};

export type Sealer = ReturnType<typeof createSealer>;
