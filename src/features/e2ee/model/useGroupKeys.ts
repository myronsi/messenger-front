import { useCallback, useEffect, useRef, useState } from 'react';
import { changedGroupMembers, trackGroupMembers } from './groupKeys';
import { keyApi } from './keyApi';
import { isIdentityChanged } from './roomCrypto';
import { useE2eeSession } from './useE2eeSession';

export const useGroupKeys = (chatId: string | null, memberIds: () => Promise<string[]>) => {
  const { session, state } = useE2eeSession();
  const ready = state.status === 'ready' && !!session;
  const runtime = ready ? session.runtime : null;
  const [changed, setChanged] = useState<{ chatId: string; ids: string[] } | null>(null);
  const membersRef = useRef(memberIds);
  membersRef.current = memberIds;

  useEffect(() => {
    if (!runtime || !chatId) return;
    void membersRef.current().then((ids) => trackGroupMembers(runtime, keyApi.send, ids)).catch(() => undefined);
  }, [runtime, chatId]);

  const onSendError = useCallback((error: unknown) => {
    if (!runtime || !chatId || !isIdentityChanged(error)) return;
    void membersRef.current().then((ids) => changedGroupMembers(runtime, ids)).then((ids) => setChanged({ chatId, ids }), () => undefined);
  }, [runtime, chatId]);

  return { changedMemberIds: changed && changed.chatId === chatId ? changed.ids : [], onSendError };
};
