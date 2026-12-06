import { useLanguage } from '@/shared/contexts/LanguageContext';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import { useOpenEncryptionSetup } from '@/shared/lib/useOpenEncryptionSetup';
import { Button } from '@/shared/ui/button';
import { ModalSurface } from '@/shared/ui/ModalSurface';
import type { RefusalReason } from '../model/groupEncryptionApi';
import { useEncryptionSwitch, type GroupEncryptionState, type SwitchView } from '../model/useEncryptionSwitch';

const REASON_TEXT = {
  limit_reached: 'reasonLimit', chat_public: 'reasonPublic', conflict: 'reasonSwitchedOff', e2ee_not_ready: 'reasonNotReady',
} as const satisfies Record<RefusalReason, string>;

const SwitchPreview = ({ view }: { view: SwitchView }) => {
  const t = useLanguage().translations.groupEncryption;
  if (view.kind === 'loading') return <p role="status" className="mb-4 text-sm text-muted-foreground">{t.loading}</p>;
  if (view.kind === 'paused') return <p data-testid="group-encryption-refusal" className="mb-4 text-sm text-muted-foreground">{t.reasonPaused}</p>;
  if (view.kind === 'error') return <p role="alert" className="mb-4 text-sm text-destructive">{t.failed}</p>;
  if (view.refusal) return <p data-testid="group-encryption-refusal" className="mb-4 text-sm text-muted-foreground">{t[REASON_TEXT[view.refusal]]}</p>;
  const { member_count: members, not_ready_count: notReady } = view.preview;
  return (
    <div className="mb-4 space-y-2 text-sm text-muted-foreground">
      <p data-testid="group-encryption-members">{fillTemplate(t.memberCount, { count: members.toLocaleString() })}</p>
      <p data-testid="group-encryption-not-ready">{notReady ? fillTemplate(t.notReadyCount, { count: notReady.toLocaleString() }) : t.allReady}</p>
      <p className="font-medium text-foreground">{t.oneWay}</p>
    </div>
  );
};

interface Props {
  chatId: string;
  state: GroupEncryptionState;
  onClose: () => void;
  onChanged: () => void;
}

export const GroupEncryptionDialog = ({ chatId, state, onClose, onChanged }: Props) => {
  const t = useLanguage().translations.groupEncryption;
  const openSetup = useOpenEncryptionSetup();
  const { view, busy, failed, turnOn, switchOff } = useEncryptionSwitch(chatId, state, onChanged);
  const title = state === 'on' ? t.switchOff : t.turnOn;
  const act = async (action: () => Promise<boolean>) => { if (await action()) onClose(); };
  const refusal = view.kind === 'preview' ? view.refusal : undefined;
  return (
    <ModalSurface label={title} onDismiss={onClose}
      className="fixed inset-0 z-100 flex items-center justify-center bg-background/80 p-4 backdrop-blur-xs animate-fade-in">
      <div data-testid="group-encryption-dialog" className="motion-panel-in w-full max-w-lg rounded-lg border border-border bg-card p-6 shadow-lg">
        <h3 className="mb-3 text-lg font-semibold leading-none tracking-tight">{title}</h3>
        {state === 'on' && <p className="mb-4 text-sm text-muted-foreground">{t.switchOffWarning}</p>}
        {state === 'large' && <p className="mb-4 text-sm text-muted-foreground">{t.reasonSwitchedOff}</p>}
        {state === 'off' && <SwitchPreview view={view} />}
        {failed && <p role="alert" className="mb-4 text-sm text-destructive">{state === 'on' ? t.switchOffFailed : t.failed}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>{t.cancel}</Button>
          {state === 'on' && (
            <Button variant="destructive" disabled={busy} onClick={() => void act(switchOff)}>{busy ? t.switchingOff : t.switchOffConfirm}</Button>
          )}
          {refusal === null && <Button disabled={busy} onClick={() => void act(turnOn)}>{busy ? t.turningOn : t.turnOnConfirm}</Button>}
          {refusal === 'e2ee_not_ready' && <Button onClick={() => { onClose(); openSetup(); }}>{t.setUp}</Button>}
        </div>
      </div>
    </ModalSurface>
  );
};
