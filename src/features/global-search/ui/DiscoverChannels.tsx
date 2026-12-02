import { useEffect, useState } from 'react';
import { Loader2, Megaphone } from 'lucide-react';
import type { Chat } from '@/entities/message';
import { countLabel } from '@/entities/chat';
import { useDiscoverChannelsQuery } from '@/entities/group';
import type { Translations } from '@/shared/contexts/LanguageContext';
import { localeOf, type AppLanguage } from '@/shared/lang/languages';
import { compactCount } from '@/shared/lib/compactCount';
import { openOwnLink } from '@/shared/lib/ownLink';
import { PublicAvatar } from '@/shared/ui/profile/PublicAvatar';
import { SectionTitle } from './hitParts';
import { SEARCH_DEBOUNCE_MS } from '../model/useGlobalSearch';

interface Props {
  query: string;
  chats: Chat[];
  translations: Translations;
  language: AppLanguage;
  onOpenChat: (chat: Chat) => void;
}

const rowClass = 'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-accent hover:text-accent-foreground';

const discoverQuery = (query: string) => {
  const text = query.trim().replace(/^@/, '');
  return [...text].length >= 2 ? [...text].slice(0, 64).join('') : '';
};

export const DiscoverChannels = ({ query, chats, translations, language, onOpenChat }: Props) => {
  const t = translations.channelComments.discover;
  const text = discoverQuery(query);
  const [debounced, setDebounced] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const { currentData, isFetching, isError } = useDiscoverChannelsQuery(debounced);
  const items = currentData ?? [];
  const open = (chatId: string | null, publicName: string | null) => {
    const chat = chatId ? chats.find((candidate) => String(candidate.id) === chatId) : undefined;
    if (chat) onOpenChat(chat);
    else if (publicName) openOwnLink(`/@${publicName}`);
  };
  return (
    <section data-testid="discover-channels">
      <SectionTitle title={t.title} />
      {isFetching && !items.length && (
        <div role="status" className="flex justify-center py-3"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label={translations.loading} /></div>
      )}
      {isError && <p className="px-4 py-2 text-sm text-muted-foreground">{t.failed}</p>}
      {!isFetching && !isError && !items.length && <p className="px-4 py-2 text-sm text-muted-foreground">{t.empty}</p>}
      {items.map(({ group, chat_id: chatId }) => (
        <button type="button" key={group.public_name ?? group.name} data-testid="discover-channel" onClick={() => open(chatId, group.public_name)}
          className={rowClass}>
          <PublicAvatar src={group.avatar_url} name={group.name} className="h-10 w-10 shrink-0 rounded-full object-cover" />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 font-medium">
              <Megaphone className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">{group.name}</span>
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {group.public_name ? `@${group.public_name} · ` : ''}
              {countLabel(translations.channels.subscribers, group.member_count, localeOf(language), compactCount(group.member_count))}
            </span>
          </span>
        </button>
      ))}
    </section>
  );
};
