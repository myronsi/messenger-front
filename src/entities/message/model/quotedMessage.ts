import { useEffect, useState } from 'react';
import type { EntityId } from '@/shared/api/entityId';
import { onAccountCleared } from '@/shared/auth/accountStorage';
import { fetchHistoryPage } from '../api/historyPage';
import { localHistoryPage } from '../api/offlineHistory';
import type { Message } from './types';

const QUOTE_PAGE = 3;
const loaded = new Map<string, Promise<Message | null>>();

const pick = (history: Message[] | undefined, messageId: EntityId) => history?.find((message) => String(message.id) === String(messageId)) ?? null;

const loadQuoted = async (chatId: EntityId, messageId: EntityId): Promise<Message | null> => {
  const local = pick((await localHistoryPage({ chatId, limit: QUOTE_PAGE, aroundId: messageId }).catch(() => null))?.history, messageId);
  if (local?.encrypted) return local;
  const page = await fetchHistoryPage({ chatId, limit: QUOTE_PAGE, aroundId: messageId });
  const remote = pick(page.data?.history as Message[] | undefined, messageId);
  return remote ? { ...remote, chat_id: remote.chat_id ?? chatId } : null;
};

export const quotedMessage = (chatId: EntityId, messageId: EntityId) => {
  const key = `${chatId}|${messageId}`;
  const running = loaded.get(key) ?? loadQuoted(chatId, messageId).catch(() => {
    loaded.delete(key);
    return null;
  });
  loaded.set(key, running);
  return running;
};

export const needsQuote = (preview: Message | undefined) => !!preview?.sealed_reply && preview.chat_id != null && !preview.is_deleted;

export const useQuotedMessage = (preview: Message | undefined): Message | undefined => {
  const [found, setFound] = useState<Message | null>(null);
  const wanted = needsQuote(preview) && preview ? `${preview.chat_id}|${preview.id}` : null;
  useEffect(() => {
    if (!wanted || !preview || preview.chat_id == null) return undefined;
    let live = true;
    void quotedMessage(preview.chat_id, preview.id).then((message) => { if (live) setFound(message); });
    return () => { live = false; };
  }, [wanted]);
  if (!wanted) return preview;
  return found && `${found.chat_id}|${found.id}` === wanted ? found : preview;
};

onAccountCleared(() => loaded.clear());
