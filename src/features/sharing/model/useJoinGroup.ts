import { useState } from 'react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { askSetupToJoin, askSetupWhenNotReady, getE2eeSetupState } from '@/shared/lib/e2eeSetupState';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import { toast } from '@/shared/ui/sonner';
import { useJoinGroupMutation, type GroupPreview } from '@/entities/group';
import { joinErrorOf, type JoinError } from './joinErrors';
import { useOpenGroupChat } from './useOpenGroupChat';

export const useJoinGroup = (preview: GroupPreview, { token, name, onDone }: { token?: string; name?: string; onDone?: () => void }) => {
  const { translations } = useLanguage();
  const t = translations.sharing;
  const openChat = useOpenGroupChat();
  const [join, { isLoading }] = useJoinGroupMutation();
  const [error, setError] = useState<JoinError | null>(null);
  const { group } = preview;
  const messages: Record<JoinError, string> = {
    not_found: t.inviteNotAvailable, banned: t.joinBanned, restricted: t.joinRestricted, too_many: t.joinTooMany,
    full: group.encrypted ? translations.groupEncryption.memberCap : translations.channels.groupFull, failed: t.joinFailed,
  };
  const submit = async (): Promise<void> => {
    if (group.encrypted && getE2eeSetupState() === 'needed') {
      askSetupToJoin(() => void submit());
      return;
    }
    setError(null);
    try {
      const chat = await join(token ? { token } : { name }).unwrap();
      toast(fillTemplate(t.joined, { name: chat.name || group.name }));
      openChat(chat.id, chat.name || group.name);
      onDone?.();
    } catch (caught) {
      if (!askSetupWhenNotReady(caught, () => void submit())) setError(joinErrorOf(caught));
    }
  };
  const blocked = error === 'banned' || error === 'not_found' || error === 'full';
  return { submit, isLoading, error, errorText: error ? messages[error] : null, blocked, openChat };
};
