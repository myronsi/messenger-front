import { useContext } from 'react';
import { Eye } from 'lucide-react';
import { countLabel } from '@/entities/chat';
import { LanguageContext, type Translations } from '@/shared/contexts/LanguageContext';
import { localeOf } from '@/shared/lang/languages';
import { compactCount } from '@/shared/lib/compactCount';

export const PostViews = ({ count, translations }: { count: number; translations: Translations }) => {
  const language = useContext(LanguageContext)?.language ?? 'en';
  const shown = compactCount(count);
  const label = countLabel(translations.channels.views, count, localeOf(language), shown);
  return (
    <span data-testid="post-views" title={label} className="inline-flex items-center gap-0.5 tabular-nums">
      <Eye size={12} aria-hidden="true" />
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
};
