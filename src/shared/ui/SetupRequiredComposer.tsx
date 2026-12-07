import type { ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { openSetupPrompt, useSetupRequired } from '@/shared/lib/e2eeSetupPrompt';
import { Button } from '@/shared/ui/button';

export const SetupRequiredComposer = () => {
  const t = useLanguage().translations.protectPrompt;
  return (
    <div data-testid="setup-required-composer" className="pointer-events-auto flex items-center gap-3 border-t border-border bg-card px-4 py-3">
      <ShieldAlert className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm text-muted-foreground">{t.composer}</p>
      <Button size="sm" onClick={openSetupPrompt}>{t.setUp}</Button>
    </div>
  );
};

export const SetupRequiredGate = ({ children }: { children: ReactNode }) => (useSetupRequired() ? <SetupRequiredComposer /> : children);
