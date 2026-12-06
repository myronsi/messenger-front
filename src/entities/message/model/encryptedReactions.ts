import { useMemo, useSyncExternalStore } from 'react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { toast } from '@/shared/ui/sonner';
import { apiClient } from '@/shared/api/client';
import type { EntityId } from '@/shared/api/entityId';
import type { components } from '@/shared/api/generated/schema';
import { onAccountCleared } from '@/shared/auth/accountStorage';
import { envelopeText, useEncryptedTextVersion } from '@/shared/lib/encryptedText';
import type { Message, ReactionInfo } from './types';

export type EncryptedReaction = components['schemas']['EncryptedReaction'];

export const REACTION_MSGTYPE = 'io.messenger.reaction';
export const REACTION_RELATION = 'm.annotation';
export const MAX_OWN_REACTIONS = 20;
export const REACTION_PAGE = 100;

type ReactionSource = Pick<Message, 'id' | 'chat_id' | 'reactions' | 'encrypted_reactions'>;

const allPages = new Map<string, EncryptedReaction[]>();
const loading = new Map<string, Promise<void>>();
const placeOf = (chatId: EntityId, messageId: EntityId) => `${chatId}|${messageId}`;
const listeners = new Set<() => void>();
let pagesVersion = 0;
const changed = () => {
  pagesVersion += 1;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const reactionPlace = (messageId: EntityId, reactionId: EntityId) => `${messageId}/reaction/${reactionId}`;

export const reactionContent = (emoji: string, messageId: EntityId) => ({
  msgtype: REACTION_MSGTYPE, body: emoji, emoji, 'm.relates_to': { rel_type: REACTION_RELATION, event_id: String(messageId), key: emoji },
});

const annotates = (content: Record<string, unknown>, messageId: EntityId, emoji: string) => {
  const relation = content['m.relates_to'];
  if (!relation || typeof relation !== 'object') return false;
  const { rel_type: type, event_id: target, key } = relation as Record<string, unknown>;
  return type === REACTION_RELATION && target === String(messageId) && key === emoji;
};

const decrypt = (chatId: string, messageId: EntityId, reaction: EncryptedReaction): string | null => {
  const state = envelopeText({
    chatId, senderId: String(reaction.user_id), messageId: reactionPlace(messageId, reaction.reaction_id), sentAt: reaction.created_at,
    envelope: reaction.encrypted,
  });
  if (state.kind !== 'text' || state.content?.msgtype !== REACTION_MSGTYPE) return null;
  const { emoji } = state.content;
  if (typeof emoji !== 'string' || emoji.length === 0 || emoji.length > 64) return null;
  return annotates(state.content, messageId, emoji) ? emoji : null;
};

export const sealedReactionsOf = (message: Pick<ReactionSource, 'id' | 'chat_id' | 'encrypted_reactions'>): EncryptedReaction[] => {
  const pages = message.chat_id == null ? undefined : allPages.get(placeOf(message.chat_id, message.id));
  if (!pages) return message.encrypted_reactions ?? [];
  const byId = new Map(pages.map((reaction) => [String(reaction.reaction_id), reaction]));
  for (const reaction of message.encrypted_reactions ?? []) byId.set(String(reaction.reaction_id), reaction);
  return [...byId.values()];
};

export const reactionsOf = (message: ReactionSource): ReactionInfo[] => {
  const plain = message.reactions ?? [];
  const sealed = sealedReactionsOf(message);
  if (!sealed.length || message.chat_id == null) return plain;
  const merged = new Map<string, ReactionInfo>(plain.map((item) => [`${item.user_id}|${item.reaction}`, item]));
  for (const reaction of sealed) {
    const emoji = decrypt(String(message.chat_id), message.id, reaction);
    if (!emoji) continue;
    const key = `${reaction.user_id}|${emoji}`;
    const known = merged.get(key);
    const ids = [...(known?.reaction_ids ?? []), reaction.reaction_id];
    merged.set(key, { ...(known ?? { user_id: reaction.user_id, reaction: emoji }), reaction_ids: ids });
  }
  return [...merged.values()];
};

export const ownSealedCount = (message: Pick<ReactionSource, 'id' | 'chat_id' | 'encrypted_reactions'>, userId: EntityId) => (
  sealedReactionsOf(message).filter((reaction) => String(reaction.user_id) === String(userId)).length
);

export const hasMoreReactions = (message: Pick<Message, 'id' | 'chat_id' | 'encrypted_reactions' | 'reaction_total'>) => (
  message.reaction_total !== undefined && message.reaction_total > sealedReactionsOf(message).length
);

const fetchAll = async (chatId: EntityId, messageId: EntityId) => {
  const items: EncryptedReaction[] = [];
  let after: string | undefined;
  do {
    const { data, error } = await apiClient.GET('/chats/{chat_id}/messages/{message_id}/reactions', {
      params: { path: { chat_id: String(chatId), message_id: String(messageId) }, query: { limit: REACTION_PAGE, ...(after ? { after } : {}) } },
    });
    if (error || !data) throw new Error('could not load the reactions');
    items.push(...data.items);
    after = data.next_cursor ?? undefined;
  } while (after);
  allPages.set(placeOf(chatId, messageId), items);
  changed();
};

export const loadAllReactions = (message: Pick<Message, 'id' | 'chat_id' | 'encrypted_reactions' | 'reaction_total'>) => {
  if (message.chat_id == null || !hasMoreReactions(message)) return Promise.resolve();
  const place = placeOf(message.chat_id, message.id);
  const running = loading.get(place) ?? fetchAll(message.chat_id, message.id).finally(() => loading.delete(place));
  loading.set(place, running);
  return running;
};

export const forgetSealedReaction = (chatId: EntityId, messageId: EntityId, reactionId: EntityId) => {
  const place = placeOf(chatId, messageId);
  const pages = allPages.get(place);
  if (!pages) return;
  allPages.set(place, pages.filter((reaction) => String(reaction.reaction_id) !== String(reactionId)));
  changed();
};

export const resetSealedReactions = () => {
  allPages.clear();
  loading.clear();
  changed();
};

export const useReactionsOf = (message: ReactionSource) => {
  const texts = useEncryptedTextVersion();
  const pages = useSyncExternalStore(subscribe, () => pagesVersion);
  return useMemo(() => reactionsOf(message), [message, texts, pages]);
};

export const noticeReactionLimit = (result: string | null, text: string | undefined) => {
  if (result === 'limit' && text) toast.error(text);
};

export const useReactionLimitNotice = () => {
  const text = useLanguage().translations.reactionLimit;
  return (result: string | null) => noticeReactionLimit(result, text);
};

onAccountCleared(resetSealedReactions);
