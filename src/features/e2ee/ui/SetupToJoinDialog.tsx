import { useLanguage } from '@/shared/contexts/LanguageContext';
import { dismissSetupToJoin, startSetupToJoin, useSetupToJoinPrompt } from '@/shared/lib/e2eeSetupState';
import { useUrlOverlay } from '@/shared/lib/useUrlOverlay';
import ConfirmModal from '@/shared/ui/ConfirmModal';

export const SetupToJoinDialog = () => {
  const t = useLanguage().translations.groupEncryption;
  const prompt = useSetupToJoinPrompt();
  const { open } = useUrlOverlay();
  if (!prompt) return null;
  return (
    <ConfirmModal title={t.joinTitle} message={t.joinNeedsSetup} confirmText={t.setUp} cancelText={t.cancel}
      onCancel={dismissSetupToJoin}
      onConfirm={() => {
        startSetupToJoin();
        open({ kind: 'settings', page: 'security', securityDetail: 'encryption' });
      }} />
  );
};
