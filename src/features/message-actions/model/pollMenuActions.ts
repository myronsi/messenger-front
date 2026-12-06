import { Lock, Undo2 } from 'lucide-react';
import { isPersistedId, type EntityId } from '@/shared/api/entityId';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import type { MenuAction } from '@/shared/ui/ContextMenuComponent';
import { isPollClosed, requestPollClose, submitPollVote, takeBackSealedVote, type Message } from '@/entities/message';

export const usePollMenuActions = (chatId: EntityId, message: Message | undefined, closeMenu: () => void): MenuAction[] => {
  const { translations } = useLanguage();
  const t = translations.polls;
  const live = message && !message.is_deleted ? message : undefined;
  const sealed = live?.encrypted ? live.sealed_poll : undefined;
  const poll = sealed ?? live?.poll;
  if (!message || !poll || !isPersistedId(message.id) || !isPersistedId(chatId) || isPollClosed(poll)) return [];
  const target = { chatId, messageId: message.id };
  const voted = sealed ? !!sealed.my_vote : !!live?.poll?.my_votes.length;
  const takeBack = () => (sealed ? takeBackSealedVote(target, t) : submitPollVote(target, [], t));
  return [
    ...(!poll.quiz && voted
      ? [{ key: 'poll-retract', icon: Undo2, label: t.takeBack, onClick: () => { closeMenu(); void takeBack(); } }] : []),
    ...(poll.can_close ? [{ key: 'poll-close', icon: Lock, label: t.closePoll, onClick: () => { closeMenu(); requestPollClose(target); } }] : []),
  ];
};
