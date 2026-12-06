import { useEffect, useState } from 'react';
import {
  previewGroupEncryption, refusalOf, switchToLargeGroup, turnOnGroupEncryption, type EncryptionPreview, type RefusalReason,
} from './groupEncryptionApi';

export type GroupEncryptionState = 'off' | 'on' | 'large';

export const encryptionStateOf = (group: { encrypted_since?: string | null; encrypted_until?: string | null }): GroupEncryptionState => {
  if (group.encrypted_until) return 'large';
  return group.encrypted_since ? 'on' : 'off';
};

export type SwitchView =
  | { kind: 'loading' }
  | { kind: 'preview'; preview: EncryptionPreview; refusal: RefusalReason | null }
  | { kind: 'error' };

export const useEncryptionSwitch = (chatId: string, state: GroupEncryptionState, onChanged: () => void) => {
  const [view, setView] = useState<SwitchView>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (state !== 'off') return undefined;
    let active = true;
    setView({ kind: 'loading' });
    void previewGroupEncryption(chatId).then(
      (preview) => { if (active) setView({ kind: 'preview', preview, refusal: preview.allowed ? null : preview.reason ?? 'conflict' }); },
      () => { if (active) setView({ kind: 'error' }); },
    );
    return () => { active = false; };
  }, [chatId, state]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setFailed(false);
    try {
      await action();
      onChanged();
      return true;
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) setView((current) => (current.kind === 'preview' ? { ...current, refusal } : current));
      if (!refusal || view.kind !== 'preview') setFailed(true);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return {
    view, busy, failed,
    turnOn: () => run(() => turnOnGroupEncryption(chatId)),
    switchOff: () => run(() => switchToLargeGroup(chatId)),
  };
};
