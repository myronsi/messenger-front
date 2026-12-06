import { useEffect, useRef } from 'react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { isE2eeEnabled } from '@/shared/lib/e2eeFlag';
import { setEncryptedTextProvider } from '@/shared/lib/encryptedText';
import { openNotificationChatInApp } from '@/shared/lib/notifications/openChat';
import { toast } from '@/shared/ui/sonner';
import { loadE2eeSession } from '../model/runtimeLoader';
import { createTextProvider } from '../model/textProvider';
import { useSetupStateSync } from '../model/useSetupStateSync';
import { useSignInUnlock } from '../model/useSignInUnlock';
import { answerPushDecryption } from '../push/answerPushes';
import { SetupToJoinDialog } from './SetupToJoinDialog';
import { VerificationDialog } from './VerificationDialog';

const INTEGRITY_TOAST_ID = 'e2ee-integrity-failed';

const showSetupNeeded = (chatId: string, texts: { setupNeeded: string; open: string }) => {
  toast(texts.setupNeeded, {
    id: `e2ee-setup-needed-${chatId}`,
    duration: 15_000,
    action: { label: texts.open, onClick: () => openNotificationChatInApp(chatId) },
  });
};

const E2eeRuntime = () => {
  const { translations } = useLanguage();
  const texts = useRef({ message: '', reload: '', setupNeeded: '', open: '', unlocked: '' });
  texts.current = {
    message: translations.historyProtection.statusIntegrityFailed, reload: translations.updateReload,
    setupNeeded: translations.groupEncryption.setupNeededToast, open: translations.groupEncryption.open,
    unlocked: translations.historyProtection.unlockedAtSignIn,
  };
  useSetupStateSync((chatId) => showSetupNeeded(chatId, texts.current));
  useSignInUnlock(() => toast.success(texts.current.unlocked));

  useEffect(() => {
    if (!isE2eeEnabled()) return undefined;
    let stop: (() => void) | null = null;
    let stopWatching: (() => void) | null = null;
    let cancelled = false;
    setEncryptedTextProvider(createTextProvider(loadE2eeSession));
    const stopAnswering = answerPushDecryption();
    void loadE2eeSession().then((session) => {
      if (cancelled) return;
      const showIntegrityFailure = () => {
        if (session.runtime.getState().status !== 'integrity-failed') return;
        toast.error(texts.current.message, {
          id: INTEGRITY_TOAST_ID,
          duration: Infinity,
          action: { label: texts.current.reload, onClick: () => window.location.reload() },
        });
      };
      stopWatching = session.runtime.subscribe(showIntegrityFailure);
      stop = session.startE2eeSession();
      showIntegrityFailure();
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      setEncryptedTextProvider(null);
      stopAnswering();
      stopWatching?.();
      stop?.();
    };
  }, []);
  return isE2eeEnabled() ? <><VerificationDialog /><SetupToJoinDialog /></> : null;
};

export default E2eeRuntime;
