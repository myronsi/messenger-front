import { useEffect, useSyncExternalStore } from 'react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import type { HistorySharing } from '../model/historySharing';
import { useE2eeSession } from '../model/useE2eeSession';

type Loading = 'encrypted' | 'join' | null;

const noSubscription = () => () => undefined;

const loadingOf = (sharing: HistorySharing | null, chatId: string, historyPending: boolean): Loading => {
  if (historyPending && !sharing?.historyReceived(chatId)) return 'encrypted';
  if (sharing?.waitingForJoin(chatId)) return 'join';
  return null;
};

export const HistoryLoading = ({ chatId, historyPending }: { chatId: string; historyPending: boolean }) => {
  const t = useLanguage().translations.groupEncryption;
  const { session, state } = useE2eeSession();
  const sharing = session?.historySharing ?? null;
  const loading = useSyncExternalStore(sharing ? sharing.subscribe : noSubscription, () => loadingOf(sharing, chatId, historyPending));
  const ready = state.status === 'ready';

  useEffect(() => {
    if (!session || !ready || !historyPending) return;
    session.historySharing.noteHistoryPending(chatId, true);
    void session.historySharing.receive().then((imported) => { if (imported > 0) session.runtime.keysChanged(); }, () => undefined);
  }, [session, ready, historyPending, chatId]);

  if (!loading) return null;
  return (
    <p role="status" data-testid="history-loading" className="mx-auto mt-2 w-fit shrink-0 rounded-full bg-card/90 px-3 py-1 text-xs text-muted-foreground shadow-sm">
      {loading === 'encrypted' ? t.loadingEarlierEncrypted : t.loadingEarlier}
    </p>
  );
};
