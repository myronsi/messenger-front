import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { EntityId } from '@/shared/api/entityId';
import { useGetGroupMembersPageQuery } from '@/entities/chat';
import { DEFAULT_AVATAR } from '@/shared/base/ui';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import type { GroupParticipant } from './GroupProfileTypes';

interface PageProps {
  chatId: EntityId;
  q: string;
  after: string;
  isLast: boolean;
  renderParticipant: (participant: GroupParticipant) => React.ReactNode;
  onMore: (cursor: string) => void;
}

const toParticipant = (member: { id: EntityId; username: string; display_name?: string | null; avatar_url?: string | null; role: GroupParticipant['role'] }): GroupParticipant => ({
  id: member.id,
  username: member.username,
  display_name: member.display_name || member.username,
  avatar_url: member.avatar_url || DEFAULT_AVATAR,
  role: member.role,
  is_owner: member.role === 'owner',
  is_admin: member.role === 'owner' || member.role === 'admin',
});

const SubscriberPage: React.FC<PageProps> = ({ chatId, q, after, isLast, renderParticipant, onMore }) => {
  const { translations } = useLanguage();
  const t = translations.channels;
  const { data, isFetching, isError, refetch } = useGetGroupMembersPageQuery({ chatId, q, after });
  if (isError) {
    return (
      <div className="flex items-center justify-between gap-3 px-3 py-4 text-sm text-muted-foreground">
        <span>{t.loadFailed}</span>
        <button type="button" onClick={() => void refetch()} className="font-semibold text-primary">{translations.sharing.retry}</button>
      </div>
    );
  }
  if (!data) {
    return <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label={translations.loading} /></div>;
  }
  if (!after && data.members.length === 0) {
    return <div className="px-3 py-4 text-center text-sm text-muted-foreground">{t.noSubscribers}</div>;
  }
  return (
    <>
      {data.members.map((member) => renderParticipant(toParticipant(member)))}
      {isLast && data.nextCursor && (
        <button type="button" disabled={isFetching} onClick={() => onMore(data.nextCursor as string)}
          className="w-full px-3 py-3 text-center text-sm font-semibold text-primary transition-colors hover:bg-accent disabled:opacity-60">
          {t.showMore}
        </button>
      )}
    </>
  );
};

interface Props {
  chatId: EntityId;
  q: string;
  renderParticipant: (participant: GroupParticipant) => React.ReactNode;
}

const ChannelSubscriberList: React.FC<Props> = ({ chatId, q, renderParticipant }) => {
  const [cursors, setCursors] = useState<string[]>(['']);
  return (
    <section data-testid="channel-subscribers" className="overflow-hidden rounded-2xl border border-border bg-card">
      {cursors.map((after, index) => (
        <SubscriberPage key={after || 'first'} chatId={chatId} q={q} after={after} isLast={index === cursors.length - 1}
          renderParticipant={renderParticipant} onMore={(cursor) => setCursors((current) => [...current, cursor])} />
      ))}
    </section>
  );
};

export default ChannelSubscriberList;
