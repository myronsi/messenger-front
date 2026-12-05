import React, { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import type { EntityId } from '@/shared/api/entityId';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { cancelOlderHistory, loadOlderHistoryState, startOlderHistory, useOlderHistory } from '../api/olderHistory';

interface DeviceSearchBarProps {
  chatId: EntityId;
  encrypted: boolean;
}

const BUTTON = 'motion-press shrink-0 rounded-full border border-border px-3 py-1 text-xs font-medium text-primary transition-colors hover:bg-accent';

export const DeviceSearchBar: React.FC<DeviceSearchBarProps> = ({ chatId, encrypted }) => {
  const { translations } = useLanguage();
  const text = translations.deviceSearch;
  const { status, loaded } = useOlderHistory(chatId);

  useEffect(() => {
    if (encrypted) void loadOlderHistoryState(chatId).catch(() => undefined);
  }, [chatId, encrypted]);

  const message = {
    idle: text.encryptedHint, paused: text.encryptedHint, running: text.loading.replace('{count}', loaded.toLocaleString()),
    done: text.done, capped: text.capped, failed: text.failed,
  }[status];
  const start = () => startOlderHistory(chatId);
  const action = status === 'running'
    ? <button type="button" data-testid="device-search-cancel" className={BUTTON} onClick={() => cancelOlderHistory(chatId)}>{text.cancel}</button>
    : status === 'done' ? null
      : <button type="button" data-testid="device-search-older" className={BUTTON} onClick={start}>{status === 'idle' ? text.searchOlder : text.resume}</button>;

  return (
    <div data-testid="device-search-bar"
      className="motion-panel-in relative z-59 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-background px-4 py-2 text-xs text-muted-foreground sm:px-6">
      <span data-testid="device-search-note" className="font-medium text-foreground">{text.onDevice}</span>
      {encrypted && (
        <span data-testid="device-search-status" aria-live="polite" className="flex min-w-0 flex-1 items-center gap-1.5">
          {status === 'running' && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />}
          <span className="min-w-0">{message}</span>
        </span>
      )}
      {encrypted && action}
    </div>
  );
};
