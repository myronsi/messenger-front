import { Hash, Tag } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { knownCategory } from '../model/channelTopics';

interface Props {
  category?: string | null;
  tags?: readonly string[] | null;
  onCategory?: (category: string) => void;
  onTag?: (tag: string) => void;
  className?: string;
}

const chipClass = 'inline-flex max-w-full items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground';
const tapClass = 'transition-colors hover:bg-accent hover:text-accent-foreground';

export const ChannelTopicChips = ({ category, tags, onCategory, onTag, className = '' }: Props) => {
  const t = useLanguage().translations.channelSettings;
  const known = knownCategory(category);
  const list = tags ?? [];
  if (!known && !list.length) return null;
  const label = known ? t.categories[known] : '';
  return (
    <ul data-testid="channel-topic-chips" aria-label={t.topics} className={`flex flex-wrap gap-1.5 ${className}`}>
      {known && (
        <li className="min-w-0">
          {onCategory ? (
            <button type="button" data-testid="channel-category-chip" className={`${chipClass} ${tapClass} font-medium text-foreground`}
              onClick={(event) => { event.stopPropagation(); onCategory(known); }}>
              <Tag className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">{label}</span>
            </button>
          ) : (
            <span data-testid="channel-category-chip" className={`${chipClass} font-medium text-foreground`}>
              <Tag className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">{label}</span>
            </span>
          )}
        </li>
      )}
      {list.map((tag) => (
        <li key={tag} className="min-w-0">
          {onTag ? (
            <button type="button" data-testid="channel-tag-chip" aria-label={`#${tag}`} className={`${chipClass} ${tapClass}`}
              onClick={(event) => { event.stopPropagation(); onTag(tag); }}>
              <Hash className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">{tag}</span>
            </button>
          ) : (
            <span data-testid="channel-tag-chip" className={chipClass}>
              <Hash className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">{tag}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
};
