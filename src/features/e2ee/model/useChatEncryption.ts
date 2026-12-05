import { useEffect, useState } from 'react';
import { isE2eeEnabled } from '@/shared/lib/e2eeFlag';
import { postChatEncryption, switchDirectChat } from './chatSwitch';
import { keyApi } from './keyApi';
import { useE2eeSession } from './useE2eeSession';

export const useChatEncryption = (chatId: string | null, encryptedSince: string | null | undefined) => {
  const { session, state } = useE2eeSession();
  const [switched, setSwitched] = useState<{ chatId: string; since: string } | null>(null);
  const since = encryptedSince ?? (switched && switched.chatId === chatId ? switched.since : null);
  const ready = state.status === 'ready';

  useEffect(() => {
    if (!isE2eeEnabled() || !session || !ready || !chatId || since) return undefined;
    let active = true;
    void switchDirectChat({ runtime: session.runtime, api: keyApi, encryptChat: postChatEncryption }, chatId).then((result) => {
      if (active && result.kind === 'switched') setSwitched({ chatId, since: result.encryptedSince });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [session, ready, chatId, since]);

  return { encryptedSince: since, encrypted: !!since };
};
