import { ShieldAlert } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useOpenEncryptionSetup } from '@/shared/lib/useOpenEncryptionSetup';
import { Button } from '@/shared/ui/button';

export const SetupNeededComposer = () => {
  const t = useLanguage().translations.groupEncryption;
  const openSetup = useOpenEncryptionSetup();
  return (
    <div data-testid="setup-needed-composer" className="pointer-events-auto flex items-center gap-3 border-t border-border bg-card px-4 py-3">
      <ShieldAlert className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm text-muted-foreground">{t.composerNeedsSetup}</p>
      <Button size="sm" onClick={openSetup}>{t.setUp}</Button>
    </div>
  );
};

export const HistoryPendingNotice = () => {
  const t = useLanguage().translations.groupEncryption;
  return (
    <p role="status" data-testid="group-history-pending"
      className="pointer-events-auto mx-auto mb-1 w-fit rounded-full bg-card/90 px-3 py-1 text-xs text-muted-foreground shadow-sm">
      {t.historyPending}
    </p>
  );
};
