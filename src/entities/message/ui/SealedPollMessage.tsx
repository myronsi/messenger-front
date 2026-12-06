import { useMemo } from 'react';
import { LockKeyhole } from 'lucide-react';
import { isPersistedId } from '@/shared/api/entityId';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { parsePollContent } from '@/shared/e2eePolls';
import type { Message } from '../model/types';
import type { SealedPoll } from '../model/richTypes';
import { encryptedNotice, useMessageEnvelope } from '../model/encryptedMessage';
import { useMessageChatId } from '../model/messageChat';
import { submitSealedVote, useOwnSealedVote, useQuizAnswer, useSealedPollResults } from '../model/sealedPolls';
import { sealedPollView } from '../model/sealedPollView';
import { PollMessage } from './PollMessage';

interface SealedPollMessageProps {
  message: Message;
  sealed: SealedPoll;
  isMine: boolean;
}

export const SealedPollMessage = ({ message, sealed, isMine }: SealedPollMessageProps) => {
  const { translations } = useLanguage();
  const state = useMessageEnvelope(message);
  const raw = state?.kind === 'text' ? state.content : undefined;
  const content = useMemo(() => parsePollContent(raw), [raw]);
  const chatId = useMessageChatId();
  const messageId = message.id;
  const target = useMemo(() => (chatId !== undefined && isPersistedId(messageId) ? { chatId, messageId } : null), [chatId, messageId]);
  const results = useSealedPollResults(target, content, sealed);
  const own = useOwnSealedVote(content, sealed);
  const answer = useQuizAnswer(content, sealed);

  if (!content) {
    const notice = state?.kind === 'text' ? translations.encryptedFailed : encryptedNotice(state ?? { kind: 'reading' }, translations);
    return (
      <span data-testid="sealed-poll-pending" className="inline-flex items-center gap-1.5 italic opacity-75">
        <LockKeyhole aria-hidden className="h-3.5 w-3.5 shrink-0" />
        {notice}
      </span>
    );
  }
  const poll = sealedPollView(content, sealed, results, own?.options ?? null, answer);
  return (
    <PollMessage message={message} poll={poll} isMine={isMine} voted={!!sealed.my_vote}
      onVote={(options) => (target ? submitSealedVote(target, content, options, own, translations.polls) : Promise.resolve(false))}
      votersOf={content.anonymous || !results ? undefined : (option) => results.voters[option] ?? []} />
  );
};
