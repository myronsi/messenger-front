import { useId, useState } from 'react';
import { useGetGroupDetailsQuery } from '@/entities/chat';
import type { EntityId } from '@/shared/api/entityId';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { Switch } from '@/shared/ui/switch';
import { toast } from '@/shared/ui/sonner';
import { useUpdateChannelSettingsMutation, type ChannelSettingsPatch } from '../api/channelSettingsApi';

type OptionKey = 'sensitive' | 'recommendable' | 'sign_posts';

interface Props {
  chatId: EntityId;
  role?: string | null;
}

const SwitchRow = ({ label, hint, checked, disabled, onChange, testId }: {
  label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (next: boolean) => void; testId: string;
}) => {
  const id = useId();
  return (
    <div className="flex items-start gap-3 border-b border-border px-3 py-3 last:border-b-0">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-sm text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </label>
      <Switch id={id} data-testid={testId} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
};

const DEFAULTS: Record<OptionKey, boolean> = { sensitive: false, recommendable: true, sign_posts: false };

export const ChannelOptions = ({ chatId, role }: Props) => {
  const { translations } = useLanguage();
  const t = translations.channelSettings.options;
  const { data: details } = useGetGroupDetailsQuery(chatId);
  const [update, { isLoading: saving }] = useUpdateChannelSettingsMutation();
  const [draft, setDraft] = useState<Partial<Record<OptionKey, boolean>>>({});
  const owner = role === 'owner';
  const manages = owner || role === 'admin';
  const byStaff = !!details?.sensitive_by_staff;
  const value = (key: OptionKey) => draft[key] ?? details?.[key] ?? DEFAULTS[key];

  const save = async (patch: ChannelSettingsPatch, key: OptionKey, next: boolean) => {
    setDraft((current) => ({ ...current, [key]: next }));
    try {
      await update({ chatId, ...patch }).unwrap();
      toast(t.saved);
    } catch {
      setDraft((current) => ({ ...current, [key]: undefined }));
      toast(t.failed);
    }
  };

  return (
    <div data-testid="channel-options" className="space-y-5">
      {manages && (
        <section className="overflow-hidden rounded-lg border border-border bg-card">
          <SwitchRow testId="channel-sign-posts" label={t.signPosts} hint={t.signPostsHint} checked={value('sign_posts')} disabled={saving}
            onChange={(next) => void save({ sign_posts: next }, 'sign_posts', next)} />
        </section>
      )}
      {owner ? (
        <section className="overflow-hidden rounded-lg border border-border bg-card">
          <SwitchRow testId="channel-sensitive" label={t.sensitive} hint={byStaff ? translations.channelSettings.staff.staffSensitive : t.sensitiveHint}
            checked={byStaff || value('sensitive')} disabled={saving || byStaff}
            onChange={(next) => void save({ sensitive: next }, 'sensitive', next)} />
          <SwitchRow testId="channel-recommendable" label={t.recommendable} hint={t.recommendableHint} checked={value('recommendable')}
            disabled={saving} onChange={(next) => void save({ recommendable: next }, 'recommendable', next)} />
        </section>
      ) : (
        <p data-testid="channel-options-owner-only" className="text-sm text-muted-foreground">{t.ownerOnly}</p>
      )}
    </div>
  );
};
