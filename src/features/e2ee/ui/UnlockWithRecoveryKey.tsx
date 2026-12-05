import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { parseRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { keyApi } from '../model/keyApi';
import { RecoveryKeyOpensNothing, unlockWithRecoveryKey, type UnlockDeps } from '../model/unlockDevice';

export const UnlockWithRecoveryKey = ({ runtime, onDone, onCancel }: {
  runtime: UnlockDeps['runtime']; onDone: () => void; onCancel: () => void;
}) => {
  const t = useLanguage().translations.historyProtection;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    const parsed = parseRecoveryKey(text);
    if (parsed?.kind !== 'device') { setError(t.finishKeyInvalid); return; }
    setBusy(true);
    setError('');
    try {
      await unlockWithRecoveryKey({ runtime, api: keyApi }, parsed.key);
      setText('');
      onDone();
    } catch (caught) {
      setError(caught instanceof RecoveryKeyOpensNothing ? t.unlockWrongKey : t.failed);
    } finally {
      parsed.key.fill(0);
      setBusy(false);
    }
  };

  return <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); if (!busy) void submit(); }}>
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="unlock-recovery-key" className="text-[13px] font-medium text-subtle-foreground">{t.recoveryKey}</Label>
      <Input id="unlock-recovery-key" type="password" autoComplete="off" className="h-11 border-input" required maxLength={128}
        value={text} onChange={(event) => setText(event.target.value)} />
    </div>
    {busy && <p role="status" className="flex items-center gap-2 text-sm text-subtle-foreground">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t.unlocking}
    </p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <Button className="h-11 font-semibold" disabled={busy || !text.trim()}>{t.unlock}</Button>
      <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={onCancel}>{t.cancel}</Button>
    </div>
  </form>;
};
