import type { Message } from './types';

const isEncryptionLine = (message: Message) => message.system_event?.kind === 'encryption_enabled';

export const encryptionStart = (messages: readonly Message[], encrypted: boolean, hasOlderPages: boolean) => {
  const firstContent = messages.findIndex((message) => !message.system_event);
  return {
    notice: encrypted && !hasOlderPages && !messages.some(isEncryptionLine),
    contentBefore: (index: number) => hasOlderPages || (firstContent >= 0 && firstContent < index),
  };
};
