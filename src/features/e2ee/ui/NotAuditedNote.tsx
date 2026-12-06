import { useLanguage } from '@/shared/contexts/LanguageContext';
import { fillTemplateNodes } from '@/shared/lib/fillTemplateNodes';
import { helpTopicUrl } from '@/shared/lib/helpSite';

export const NotAuditedNote = () => {
  const t = useLanguage().translations.historyProtection;
  const link = (
    <a href={helpTopicUrl('encryption')} target="_blank" rel="noopener noreferrer"
      className="rounded-sm text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
      {t.notAuditedLink}
    </a>
  );
  return <p data-testid="e2ee-not-audited" className="text-xs text-muted-foreground">{fillTemplateNodes(t.notAudited, { link })}</p>;
};
