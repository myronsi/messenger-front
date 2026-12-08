import { useCallback, useEffect, useRef } from 'react';
import type { Message } from '@/entities/message';
import type { EntityId } from '@/shared/api/entityId';
import { useLatest } from './useLatest';

export const ENCRYPTION_CATCH_UP_LIMIT_MS = 10_000;

interface EncryptionCatchUpOptions {
  encrypted: boolean;
  messages: Message[];
  refresh: () => Promise<boolean | void>;
  resend: (message: Message) => void;
  fail: (messageId: EntityId) => void;
}

const sameMessage = (message: Message, id: string) => String(message.client_temp_id ?? message.id) === id || String(message.id) === id;

export const useEncryptionCatchUp = ({ encrypted, messages, refresh, resend, fail }: EncryptionCatchUpOptions) => {
  const waiting = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const retried = useRef(new Set<string>());
  const latest = useLatest({ encrypted, messages, refresh, resend, fail });

  const settle = useCallback((id: string) => {
    const timer = waiting.current.get(id);
    if (timer === undefined) return false;
    clearTimeout(timer);
    waiting.current.delete(id);
    return true;
  }, []);

  const giveUp = useCallback((id: string) => {
    if (settle(id)) latest.current.fail(id);
  }, [latest, settle]);

  const resendWaiting = useCallback(() => {
    [...waiting.current.keys()].forEach((id) => {
      settle(id);
      const message = latest.current.messages.find((item) => sameMessage(item, id));
      if (message) latest.current.resend(message);
    });
  }, [latest, settle]);

  useEffect(() => {
    if (encrypted) resendWaiting();
  }, [encrypted, resendWaiting]);

  useEffect(() => () => {
    waiting.current.forEach((timer) => clearTimeout(timer));
    waiting.current.clear();
  }, []);

  return useCallback((messageId: EntityId, code?: string) => {
    const id = String(messageId);
    if (code !== 'chat_encrypted' || retried.current.has(id)) return false;
    retried.current.add(id);
    waiting.current.set(id, setTimeout(() => giveUp(id), ENCRYPTION_CATCH_UP_LIMIT_MS));
    if (latest.current.encrypted) {
      resendWaiting();
      return true;
    }
    void latest.current.refresh().then((now) => {
      if (now === false) giveUp(id);
    }, () => giveUp(id));
    return true;
  }, [giveUp, latest, resendWaiting]);
};
