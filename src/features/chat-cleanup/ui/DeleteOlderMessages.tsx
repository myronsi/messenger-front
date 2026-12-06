import { useEffect } from 'react';
import { Eraser } from 'lucide-react';
import { closeDeleteOlder, useDeleteOlderRequest } from '@/entities/message';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { toast } from '@/shared/ui/sonner';
import { useChatCleanup, type CleanupTarget } from '../model/useChatCleanup';
import { ChatCleanupDialog } from './ChatCleanupDialog';

const useOlderCleanup = () => {
  const { translations } = useLanguage();
  const cleanup = useChatCleanup(() => undefined, (message) => toast(message || translations.errorLoading));
  const dialog = <ChatCleanupDialog request={cleanup.request} onCancel={cleanup.close} onConfirm={cleanup.confirm} />;
  return { open: cleanup.open, dialog, text: translations.chatCleanup.older };
};

export const DeleteOlderHost = ({ target }: { target: CleanupTarget | null }) => {
  const requested = useDeleteOlderRequest();
  const { open, dialog } = useOlderCleanup();
  useEffect(() => {
    if (!target || requested === null || requested !== String(target.chatId)) return;
    closeDeleteOlder();
    open({ kind: 'older', target });
  }, [requested, target, open]);
  return dialog;
};

export const UnencryptedHistoryRow = ({ target }: { target: CleanupTarget }) => {
  const { open, dialog, text } = useOlderCleanup();
  return (
    <section data-testid="chat-info-encryption" className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{text.section}</h3>
      <button type="button" data-testid="delete-unencrypted-history" onClick={() => open({ kind: 'older', target })}
        className="flex w-full items-center gap-3 rounded-lg border border-border bg-card px-3 py-3 text-left transition-colors hover:bg-accent/50">
        <Eraser className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-sm font-medium text-foreground">{text.infoRow}</span>
      </button>
      {dialog}
    </section>
  );
};
