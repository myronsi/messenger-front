import { useState } from 'react';
import { ChevronRight, ShieldCheck } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { encryptionStateOf } from '../model/useEncryptionSwitch';
import { GroupEncryptionDialog } from './GroupEncryptionDialog';

interface Props {
  chatId: string;
  group: { encrypted_since?: string | null; encrypted_until?: string | null };
  onChanged?: () => void;
}

export const GroupEncryptionRow = ({ chatId, group, onChanged }: Props) => {
  const t = useLanguage().translations.groupEncryption;
  const [open, setOpen] = useState(false);
  const state = encryptionStateOf(group);
  const value = { off: t.stateOff, on: t.stateOn, large: t.stateLarge }[state];
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-card">
      <button type="button" data-testid="group-encryption-row" onClick={() => setOpen(true)}
        className="flex min-h-[48px] w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-accent/60">
        <ShieldCheck className="h-5 w-5 shrink-0 text-subtle-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-sm text-foreground">{t.title}</span>
        <span className="max-w-[45%] truncate text-sm text-muted-foreground">{value}</span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      {open && <GroupEncryptionDialog chatId={chatId} state={state} onClose={() => setOpen(false)} onChanged={() => onChanged?.()} />}
    </section>
  );
};
