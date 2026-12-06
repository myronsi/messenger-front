import { useEffect, useState } from 'react';
import { peekEnvelope, useEncryptedTextVersion, type EnvelopeText } from '@/shared/lib/encryptedText';
import { useLatestRef } from '@/shared/lib/useLatestRef';
import type { ApprovalRequest } from '@/entities/chat';

export interface RequestPreview {
  text: string | null;
  confirmed: boolean;
}

const readOf = (request: ApprovalRequest) => {
  const envelope = request.preview_encrypted;
  if (!envelope || request.chat_id == null || !request.requester) return null;
  return {
    key: `${request.id}|${envelope.session_id}|${envelope.ciphertext}`,
    read: {
      chatId: String(request.chat_id), senderId: String(request.requester.id), messageId: `request-${request.id}`,
      sentAt: request.created_at ?? undefined, envelope,
    },
  };
};

export const useRequestPreview = (request: ApprovalRequest): RequestPreview | null => {
  const version = useEncryptedTextVersion();
  const target = readOf(request);
  const latest = useLatestRef(target);
  const [result, setResult] = useState<{ key: string; text: EnvelopeText } | null>(null);
  const key = target?.key ?? null;

  useEffect(() => {
    const current = latest.current;
    if (!key || !current) return undefined;
    let live = true;
    void peekEnvelope(current.read).then((text) => { if (live) setResult({ key, text }); });
    return () => { live = false; };
  }, [key, version, latest]);

  if (!target) return request.message_text ? { text: request.message_text, confirmed: true } : null;
  const read = result?.key === key ? result.text : null;
  return read?.kind === 'text' ? { text: read.text, confirmed: read.confirmed } : { text: null, confirmed: true };
};
