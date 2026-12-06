import React from 'react';
import { ChevronRight, MessageCircle, ShieldOff, SlidersHorizontal, Tag, Trash2 } from 'lucide-react';
import { isChannelMode } from '@/entities/chat';
import { ChannelSuspendedBanner, ChannelTopicChips, isSuspendedChannel, knownCategory } from '@/entities/group';
import { ProfileBio } from '@/entities/message';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { UnencryptedHistoryRow } from '@/features/chat-cleanup';
import { isGoApi } from '@/shared/api/goSocket';
import { encryptionStateOf, GroupEncryptionRow } from '@/features/group-encryption';
import { isE2eeEnabled } from '@/shared/lib/e2eeFlag';
import type { GroupTranslations } from './groupChatTypes';
import type { GroupProfileDialogProps, GroupRole } from './GroupProfileTypes';
import GroupRoleHistoryRow from './GroupRoleHistoryRow';
import GroupSharingRows from './GroupSharingRows';
import type { GroupSharingView } from './GroupSharingPage';

interface Props {
  model: GroupProfileDialogProps;
  canDeleteGroup: boolean;
  currentRole: GroupRole;
  onOpenRoleHistory: () => void;
  onOpenSharing: (view: GroupSharingView) => void;
}

const Heading = ({ children }: { children: React.ReactNode }) => (
  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{children}</h3>
);

const GroupProfileDetailsPanel: React.FC<Props> = ({ model, canDeleteGroup, currentRole, onOpenRoleHistory, onOpenSharing }) => {
  const { translations: raw } = useLanguage();
  const t = raw as unknown as GroupTranslations;
  const { groupDetails, onDeleteGroup } = model;
  const manages = currentRole === 'owner' || currentRole === 'admin';
  const description = groupDetails?.description?.trim();
  const channel = isChannelMode(groupDetails?.group_mode);
  const encrypted = encryptionStateOf(groupDetails ?? {}) === 'on';
  const ct = raw.channels;
  return (
    <div data-testid="group-info-panel" className="min-h-full space-y-5 px-5 py-4 md:py-3">
      {channel && isSuspendedChannel(groupDetails) && <ChannelSuspendedBanner />}
      {description && (
        <section className="space-y-1">
          <Heading>{t.groupAbout}</Heading>
          <ProfileBio text={description} />
        </section>
      )}

      {channel && <ChannelTopicChips category={groupDetails?.category} tags={groupDetails?.tags} />}

      {manages ? (
        <section className="space-y-2">
          <Heading>{channel ? ct.manageChannel : t.manageGroup}</Heading>
          {isGoApi() && <GroupSharingRows publicName={groupDetails?.public_name ?? null} encrypted={encrypted} onOpen={onOpenSharing} />}
          {!channel && currentRole === 'owner' && groupDetails && isGoApi() && isE2eeEnabled() && (
            <GroupEncryptionRow chatId={String(model.chatId)} group={groupDetails} />
          )}
          <GroupRoleHistoryRow chatId={model.chatId} onOpen={onOpenRoleHistory} />
        </section>
      ) : !channel && (
        <GroupRoleHistoryRow chatId={model.chatId} onOpen={onOpenRoleHistory} />
      )}

      {channel && (manages || currentRole === 'moderator') && (
        <button type="button" data-testid="channel-comments-row" onClick={() => onOpenSharing('comments')}
          className="flex min-h-[48px] w-full items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-left transition-colors hover:bg-accent/60">
          <MessageCircle className="h-5 w-5 shrink-0 text-subtle-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-sm text-foreground">{raw.channelComments.settings.title}</span>
          {manages && (
            <span className="text-sm text-muted-foreground">
              {groupDetails?.comments_enabled === false ? raw.channelComments.settings.off : raw.channelComments.settings.on}
            </span>
          )}
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      )}

      {channel && manages && (
        <button type="button" data-testid="channel-topics-row" onClick={() => onOpenSharing('topics')}
          className="flex min-h-[48px] w-full items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-left transition-colors hover:bg-accent/60">
          <Tag className="h-5 w-5 shrink-0 text-subtle-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-sm text-foreground">{raw.channelSettings.topics}</span>
          {knownCategory(groupDetails?.category) && (
            <span className="max-w-[45%] truncate text-sm text-muted-foreground">
              {raw.channelSettings.categories[knownCategory(groupDetails?.category) ?? 'other']}
            </span>
          )}
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      )}

      {channel && manages && (
        <button type="button" data-testid="channel-options-row" onClick={() => onOpenSharing('options')}
          className="flex min-h-[48px] w-full items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-left transition-colors hover:bg-accent/60">
          <SlidersHorizontal className="h-5 w-5 shrink-0 text-subtle-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-sm text-foreground">{raw.channelSettings.options.title}</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      )}

      {!channel && groupDetails?.encrypted_since && (
        <UnencryptedHistoryRow target={{ chatId: model.chatId, name: groupDetails.name, isGroup: true, isSaved: false, canClearForEveryone: manages }} />
      )}

      {channel && (
        <p data-testid="channel-not-encrypted" className="flex items-center gap-2 text-sm text-muted-foreground">
          <ShieldOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          {ct.notEncrypted}
        </p>
      )}

      {canDeleteGroup && (
        <button
          type="button"
          onClick={onDeleteGroup}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-destructive/30 px-4 py-3 text-sm font-medium text-destructive transition-colors hover:bg-destructive-soft"
        >
          <Trash2 className="h-4 w-4" />
          {channel ? ct.deleteChannel : t.deleteGroup || 'Delete group'}
        </button>
      )}
    </div>
  );
};

export default GroupProfileDetailsPanel;
