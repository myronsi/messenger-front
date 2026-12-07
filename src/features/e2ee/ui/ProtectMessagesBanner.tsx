import { ChevronRight, ShieldAlert } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { openSetupPrompt, useSetupPending, useSetupRequired } from '@/shared/lib/e2eeSetupPrompt';

export const ProtectMessagesBanner = () => {
  const t = useLanguage().translations.protectPrompt;
  const pending = useSetupPending();
  const required = useSetupRequired();
  if (!pending) return null;
  return (
    <button type="button" onClick={openSetupPrompt} data-testid="protect-messages-banner"
      className="mx-3 mb-1 mt-2.5 flex items-center gap-3 rounded-xl bg-primary/10 px-3.5 py-3 text-left text-primary transition-colors hover:bg-primary/15">
      <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-[15px] font-medium">{required ? t.bannerRequired : t.banner}</span>
      <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
    </button>
  );
};
