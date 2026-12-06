import { useState } from 'react';
import { useGetGroupDetailsQuery } from '@/entities/chat';
import type { EntityId } from '@/shared/api/entityId';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { toast } from '@/shared/ui/sonner';
import { useUpdateChannelSettingsMutation } from '../api/channelSettingsApi';
import { SwitchRow } from './SwitchRow';

export const LinkHistorySetting = ({ chatId, role }: { chatId: EntityId; role?: string | null }) => {
  const t = useLanguage().translations.groupEncryption;
  const { data: details } = useGetGroupDetailsQuery(chatId);
  const [update, { isLoading: saving }] = useUpdateChannelSettingsMutation();
  const [draft, setDraft] = useState<boolean | null>(null);
  const encrypted = !!details?.encrypted_since && !details.encrypted_until;
  if (!encrypted || (role !== 'owner' && role !== 'admin')) return null;

  const save = async (next: boolean) => {
    setDraft(next);
    try {
      await update({ chatId, history_for_link_joins: next }).unwrap();
    } catch {
      setDraft(null);
      toast(t.linkHistoryFailed);
    }
  };

  return (
    <section className="mb-5 overflow-hidden rounded-lg border border-border bg-card">
      <SwitchRow testId="group-link-history" label={t.linkHistory} hint={t.linkHistoryHint} checked={draft ?? !!details?.history_for_link_joins}
        disabled={saving} onChange={(next) => void save(next)} />
    </section>
  );
};
