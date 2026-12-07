import { useEffect, useRef } from 'react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useOpenEncryptionSetup } from '@/shared/lib/useOpenEncryptionSetup';
import { isE2eeEnabled } from '@/shared/lib/e2eeFlag';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import { setEncryptedTextProvider } from '@/shared/lib/encryptedText';
import { openNotificationChatInApp } from '@/shared/lib/notifications/openChat';
import { toast } from '@/shared/ui/sonner';
import { loadE2eeSession } from '../model/runtimeLoader';
import { createTextProvider } from '../model/textProvider';
import { useAskOwnDevices } from '../model/useAskOwnDevices';
import { useSetupPromptSync } from '../model/useSetupPromptSync';
import { useSetupStateSync } from '../model/useSetupStateSync';
import { useSignInUnlock } from '../model/useSignInUnlock';
import { answerPushDecryption } from '../push/answerPushes';
import { ProtectMessagesDialog } from './ProtectMessagesDialog';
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
  const texts = useRef({ message: '', reload: '', sharing: '', setupNeeded: '', open: '', unlocked: '' });
  texts.current = {
    message: translations.historyProtection.statusIntegrityFailed, reload: translations.updateReload, sharing: translations.groupEncryption.sharingHistory,
    setupNeeded: translations.groupEncryption.setupNeededToast, open: translations.groupEncryption.open,
    unlocked: translations.historyProtection.unlockedAtSignIn,
  };
  useSetupStateSync((chatId) => showSetupNeeded(chatId, texts.current));
  useSignInUnlock(() => toast.success(texts.current.unlocked));
  useAskOwnDevices(useOpenEncryptionSetup());
  useSetupPromptSync();

  useEffect(() => {
    if (!isE2eeEnabled()) return undefined;
    let stop: (() => void) | null = null;
    let stopWatching: (() => void) | null = null;
    let stopProgress: (() => void) | null = null;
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
      stopProgress = session.subscribeHistoryProgress((chatId, percent) => {
        const id = `e2ee-history-${chatId}`;
        if (percent >= 100) toast.dismiss(id);
        else toast.loading(fillTemplate(texts.current.sharing, { percent: String(Math.round(percent)) }), { id });
      });
      stop = session.startE2eeSession();
      showIntegrityFailure();
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      setEncryptedTextProvider(null);
      stopAnswering();
      stopWatching?.();
      stopProgress?.();
      stop?.();
    };
  }, []);
  return isE2eeEnabled() ? <><VerificationDialog /><SetupToJoinDialog /><ProtectMessagesDialog /></> : null;
};

export default E2eeRuntime;
