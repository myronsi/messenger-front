import { Lock } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';

export const EncryptedBadge = () => {
  const t = useLanguage().translations.groupEncryption;
  return (
    <span data-testid="encrypted-badge" className="inline-flex shrink-0 items-center gap-1">
      <Lock className="h-3 w-3" aria-hidden="true" />
      {t.badge}
    </span>
  );
};
