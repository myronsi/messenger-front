import { useCallback } from 'react';
import { useUrlOverlay } from './useUrlOverlay';

export const useOpenEncryptionSetup = () => {
  const { open } = useUrlOverlay();
  return useCallback(() => open({ kind: 'settings', page: 'security', securityDetail: 'encryption' }), [open]);
};
