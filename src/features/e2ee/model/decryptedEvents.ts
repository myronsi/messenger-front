import type { ServerEvent } from '@myronsi/messenger-api';
import { forgetEncryptedChat, forgetEncryptedTexts } from '@/shared/lib/encryptedText';

export const forgetDecryptedFor = (event: ServerEvent) => {
  const chatId = event.chat_id;
  if (chatId === null || chatId === undefined) return;
  if (event.type === 'edit') forgetEncryptedTexts(chatId, [event.data.message.id]);
  else if (event.type === 'delete') forgetEncryptedTexts(chatId, [event.data.message_id]);
  else if (event.type === 'history_cleared') forgetEncryptedChat(chatId, event.data.before_message_id);
  else if (event.type === 'chat_deleted') forgetEncryptedChat(chatId);
};
