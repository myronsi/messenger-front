import { Loader2 } from 'lucide-react';
import { countLabel, isChannelMode } from '@/entities/chat';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { Button } from '@/shared/ui/button';
import { PublicCard } from '@/shared/ui/profile/PublicCard';
import { localeOf } from '@/shared/lang/languages';
import { AdultBadge, ChannelTopicChips, EncryptedBadge, isAdultChannel, type GroupPreview } from '@/entities/group';
import { useJoinGroup } from '../model/useJoinGroup';

interface GroupJoinCardProps {
  preview: GroupPreview;
  token?: string;
  name?: string;
  onDone?: () => void;
  join?: ReturnType<typeof useJoinGroup>;
}

export const GroupJoinCard = ({ preview, token, name, onDone, join: shared }: GroupJoinCardProps) => {
  const { translations, language } = useLanguage();
  const t = translations.sharing;
  const own = useJoinGroup(preview, { token, name, onDone });
  const { submit, isLoading, errorText, blocked, openChat } = shared ?? own;
  const { group, chat_id: chatId } = preview;
  const channel = isChannelMode(group.group_mode);
  const members = countLabel(channel ? translations.channels.subscribers : t.members, group.member_count, localeOf(language));
  const p = translations.channelSettings.preview;
  return (
    <PublicCard signedIn seed={group.public_name || group.name} name={group.name} avatarUrl={group.avatar_url} text={group.description}
      subtitle={<>
        {isAdultChannel(group) && <><AdultBadge /><span aria-hidden="true">·</span></>}
        {group.encrypted && <><EncryptedBadge /><span aria-hidden="true">·</span></>}
        {group.public_name && <><span>@{group.public_name}</span><span aria-hidden="true">·</span></>}<span>{members}</span>
      </>}>
      <ChannelTopicChips category={group.category} tags={group.tags} />
      {errorText && <p role="alert" className="text-sm text-destructive">{errorText}</p>}
      {chatId ? (
        <>
          <p className="text-sm text-muted-foreground">{t.alreadyMember}</p>
          <Button type="button" onClick={() => { openChat(chatId, group.name); onDone?.(); }}>{t.openChat}</Button>
        </>
      ) : (
        <Button type="button" data-testid="group-join-button" onClick={() => void submit()} disabled={isLoading || blocked}>
          {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
          {channel ? (isLoading ? p.subscribing : p.subscribe) : (isLoading ? t.joining : t.join)}
        </Button>
      )}
    </PublicCard>
  );
};
