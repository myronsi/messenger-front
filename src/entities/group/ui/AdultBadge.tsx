import { useLanguage } from '@/shared/contexts/LanguageContext';

export const AdultBadge = ({ className = '' }: { className?: string }) => {
  const t = useLanguage().translations.channelSettings;
  return (
    <span data-testid="adult-badge" title={t.adultLabel} aria-label={t.adultLabel} role="img"
      className={`inline-flex shrink-0 items-center rounded border border-destructive/40 px-1 text-[10px] font-semibold leading-4 text-destructive ${className}`}>
      18+
    </span>
  );
};
