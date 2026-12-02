import { useContext } from 'react';
import { ChevronRight, MessageCircle } from 'lucide-react';
import { countLabel } from '@/entities/chat';
import { LanguageContext, type Translations } from '@/shared/contexts/LanguageContext';
import { localeOf } from '@/shared/lang/languages';
import { compactCount } from '@/shared/lib/compactCount';
import { isPersistedId } from '@/shared/api/entityId';
import type { Message } from '../model/types';
import { PostCommentsContext, showsCommentsButton } from '../model/postComments';

interface Props {
  count: number;
  isMine: boolean;
  translations: Translations;
  onOpen: () => void;
}

export const PostCommentsButton = ({ count, isMine, translations, onOpen }: Props) => {
  const language = useContext(LanguageContext)?.language ?? 'en';
  const t = translations.channelComments;
  const label = count > 0 ? countLabel(t.count, count, localeOf(language), compactCount(count)) : t.leave;
  return (
    <button type="button" data-testid="post-comments-button"
      onClick={(event) => { event.stopPropagation(); onOpen(); }}
      onDoubleClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
      className={`motion-press mt-1 flex w-full min-w-[10rem] items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-left text-sm font-medium text-primary shadow-sm transition-colors hover:bg-accent ${
        isMine ? 'self-end' : 'self-start'}`}>
      <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  );
};

interface SlotProps {
  message: Message;
  isMine: boolean;
  translations: Translations;
  selecting: boolean;
}

export const PostCommentsSlot = ({ message, isMine, translations, selecting }: SlotProps) => {
  const handlers = useContext(PostCommentsContext);
  if (!handlers || selecting || !isPersistedId(message.id) || !showsCommentsButton(message, handlers.channelOff)) return null;
  return <PostCommentsButton count={message.comment_count ?? 0} isMine={isMine} translations={translations} onOpen={() => handlers.open(message)} />;
};
