import { useEffect, useId, useState, type ReactNode } from 'react';
import { Hash, Loader2, Plus, X } from 'lucide-react';
import { useGetGroupDetailsQuery } from '@/entities/chat';
import { CHANNEL_CATEGORIES, MAX_CHANNEL_TAGS, cleanTag, knownCategory, type ChannelCategory } from '@/entities/group';
import type { EntityId } from '@/shared/api/entityId';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import { Button } from '@/shared/ui/button';
import { toast } from '@/shared/ui/sonner';
import { useUpdateChannelSettingsMutation } from '../api/channelSettingsApi';
import { topicsErrorOf, type TopicsError } from '../model/topicsError';

interface Props {
  chatId: EntityId;
}

const Heading = ({ id, children }: { id?: string; children: ReactNode }) => (
  <h3 id={id} className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{children}</h3>
);

const pillClass = (selected: boolean) => `rounded-full border px-3 py-1.5 text-sm transition-colors disabled:opacity-50 ${
  selected ? 'border-primary bg-primary/10 text-primary' : 'border-border text-foreground hover:bg-accent'}`;

const sameTags = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((tag, index) => tag === b[index]);

export const ChannelTopicsEditor = ({ chatId }: Props) => {
  const t = useLanguage().translations.channelSettings;
  const categoryLabel = useId();
  const tagInput = useId();
  const { data: details } = useGetGroupDetailsQuery(chatId);
  const [update, { isLoading: saving }] = useUpdateChannelSettingsMutation();
  const savedCategory = knownCategory(details?.category);
  const savedTags = details?.tags ?? [];
  const [category, setCategory] = useState<ChannelCategory | null>(savedCategory);
  const [tags, setTags] = useState<string[]>(savedTags);
  const [draft, setDraft] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<TopicsError | null>(null);
  const savedKey = `${savedCategory ?? ''}|${savedTags.join(',')}`;
  useEffect(() => {
    const [nextCategory, nextTags] = savedKey.split('|');
    setCategory(knownCategory(nextCategory));
    setTags(nextTags ? nextTags.split(',') : []);
  }, [savedKey]);

  const isPublic = !!details?.public_name;
  const changed = category !== savedCategory || !sameTags(tags, savedTags) || !!draft.trim();

  const addTags = (values: string[], rest: string) => {
    let next = tags;
    let problem: string | null = null;
    for (const value of values.filter((item) => item.trim())) {
      const tag = cleanTag(value);
      if (!tag) { problem = t.tagInvalid; rest = value; break; }
      if (next.includes(tag)) continue;
      if (next.length >= MAX_CHANNEL_TAGS) { problem = t.tagLimit; rest = value; break; }
      next = [...next, tag];
    }
    if (next !== tags) { setTags(next); setError(null); }
    setDraft(rest);
    setHint(problem);
  };

  const addTag = () => { if (draft.trim()) addTags([draft], ''); };

  const typeTag = (value: string) => {
    if (!value.includes(',')) { setDraft(value); setHint(null); return; }
    const parts = value.split(',');
    addTags(parts.slice(0, -1), parts[parts.length - 1]);
  };

  const save = async () => {
    setError(null);
    const pending = draft.trim() ? cleanTag(draft) : null;
    if (draft.trim() && !pending) { setHint(t.tagInvalid); return; }
    const next = pending && !tags.includes(pending) ? [...tags, pending] : tags;
    if (next.length > MAX_CHANNEL_TAGS) { setHint(t.tagLimit); return; }
    setTags(next);
    setDraft('');
    try {
      await update({ chatId, category, tags: next }).unwrap();
      toast(t.saved);
    } catch (caught) {
      setError(topicsErrorOf(caught));
    }
  };

  return (
    <div data-testid="channel-topics-editor" className="space-y-5">
      <p className="text-sm text-muted-foreground">{t.topicsHint}</p>
      {details && !isPublic && (
        <p role="note" data-testid="channel-topics-needs-public" className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
          {t.needsPublicName}
        </p>
      )}
      <section className="space-y-2">
        <Heading id={categoryLabel}>{t.category}</Heading>
        <div role="radiogroup" aria-labelledby={categoryLabel} className="flex flex-wrap gap-2">
          {[null, ...CHANNEL_CATEGORIES].map((value) => (
            <button key={value ?? 'none'} type="button" role="radio" aria-checked={category === value} data-testid={`channel-category-${value ?? 'none'}`}
              disabled={!isPublic || saving} onClick={() => { setCategory(value); setError(null); }} className={pillClass(category === value)}>
              {value ? t.categories[value] : t.noCategory}
            </button>
          ))}
        </div>
      </section>
      <section className="space-y-2">
        <Heading>{t.tags}</Heading>
        {tags.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label={t.tags}>
            {tags.map((tag) => (
              <li key={tag} data-testid="channel-tag" className="inline-flex items-center gap-1 rounded-full border border-border bg-card py-1 pl-2.5 pr-1 text-sm">
                <Hash className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />{tag}
                <button type="button" aria-label={fillTemplate(t.removeTag, { tag })} disabled={!isPublic || saving}
                  onClick={() => { setTags(tags.filter((item) => item !== tag)); setHint(null); setError(null); }}
                  className="rounded-full p-1 text-muted-foreground hover:bg-accent disabled:opacity-50">
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); addTag(); }}>
          <label htmlFor={tagInput} className="sr-only">{t.tagPlaceholder}</label>
          <input id={tagInput} data-testid="channel-tag-input" value={draft} maxLength={64} placeholder={t.tagPlaceholder}
            disabled={!isPublic || saving || tags.length >= MAX_CHANNEL_TAGS} autoCapitalize="none" autoCorrect="off" spellCheck={false}
            onChange={(event) => typeTag(event.target.value)}
            onKeyDown={(event) => { if (event.key === ',') { event.preventDefault(); addTag(); } }}
            className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" />
          <Button type="submit" variant="outline" disabled={!isPublic || saving || !draft.trim() || tags.length >= MAX_CHANNEL_TAGS} aria-label={t.addTag}>
            <Plus className="h-4 w-4" />
          </Button>
        </form>
        <p className={`text-xs ${hint ? 'text-destructive' : 'text-muted-foreground'}`} aria-live="polite">{hint ?? t.tagsHint}</p>
      </section>
      {error && <p role="alert" data-testid="channel-topics-error" className="text-sm text-destructive">{t.errors[error]}</p>}
      <Button type="button" data-testid="channel-topics-save" className="w-full" disabled={!isPublic || !changed || saving} onClick={() => void save()}>
        {saving && <Loader2 className="h-4 w-4 animate-spin" />}{t.save}
      </Button>
    </div>
  );
};
