export { default as E2eeRuntime } from './ui/E2eeRuntime';
export { isE2eeEnabled } from '@/shared/lib/e2eeFlag';
export { HistoryProtectionSettings } from './ui/HistoryProtectionSettings';
export { ContactVerification } from './ui/ContactVerification';
export { clearSetupMarker } from './model/setupMarker';
export { useChatEncryption } from './model/useChatEncryption';
export { findHistoryUnlock, removeHistoryUnlock, type PasskeyUnlock } from './model/historyUnlocks';
export { useGroupKeys } from './model/useGroupKeys';
export { useCanEncrypt } from './model/useCanEncrypt';
