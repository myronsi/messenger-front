import { useMemo } from 'react';
import { shownMedia } from './encryptedAudio';
import { useMessageEnvelope } from './encryptedMessage';
import type { EncryptedSource } from './types';

export const useEncryptedListItem = (source: EncryptedSource) => {
  const state = useMessageEnvelope(source);
  const content = state?.kind === 'text' ? state.content : undefined;
  const shown = useMemo(() => (content ? shownMedia(source, content) : []), [content, source]);
  return { state, shown, caption: state?.kind === 'text' && content ? state.text.trim() : '' };
};
