import { readEnvelope } from '@/shared/lib/encryptedText';
import { notificationAccount } from '@/shared/lib/notifications/api';
import { pollPushText, PUSH_DECRYPT_MESSAGE, pushToRead } from './pushText';

const textFor = async (push: unknown) => {
  const fields = typeof push === 'object' && push !== null ? push as Record<string, unknown> : {};
  const account = notificationAccount();
  const read = pushToRead({
    encrypted: true, preview: true, user_id: fields.account, chat_id: fields.chatId, message_id: fields.messageId,
    sender_id: fields.senderId, envelope: fields.envelope,
  }, account);
  if (!read) return null;
  const state = await readEnvelope({ chatId: read.chatId, messageId: read.messageId, senderId: read.senderId, envelope: read.envelope });
  if (state.kind !== 'text') return null;
  return state.content ? pollPushText(state.content) : state.text;
};

export const answerPushDecryption = (container: ServiceWorkerContainer | undefined = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker) => {
  if (!container) return () => undefined;
  const onMessage = (event: MessageEvent<unknown>) => {
    const data = event.data as { type?: unknown; push?: unknown } | null;
    const port = event.ports[0];
    if (data?.type !== PUSH_DECRYPT_MESSAGE || !port) return;
    void textFor(data.push).catch(() => null).then((text) => port.postMessage({ text }));
  };
  container.addEventListener('message', onMessage);
  return () => container.removeEventListener('message', onMessage);
};
