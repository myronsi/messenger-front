import type { EntityId } from '@/shared/api/entityId';
import { plainText, richCopyText, type Message } from '@/entities/message';

export const messageCopyText = (message: Message) => {
  if (message.sticker) return '';
  if (message.poll || message.contact || message.location) return richCopyText(message) ?? '';
  return plainText(message).trim();
};

export const selectionCopyText = (messages: Message[], ids: ReadonlySet<EntityId>) => messages
  .filter((message) => ids.has(message.id))
  .map(messageCopyText)
  .filter(Boolean)
  .join('\n\n');

export const isEditableTarget = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
};
