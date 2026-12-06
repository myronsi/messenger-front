import type { EntityId } from '@/shared/api/entityId';
import type { components } from '@/shared/api/generated/schema';
import { EncryptionUnavailable, encryptionUserId } from '@/shared/lib/encryptedText';

type ChatState = Pick<components['schemas']['Chat'], 'type' | 'encrypted_since' | 'encrypted_until' | 'peer'>;

export const sealingMembers = (chat: ChatState, meId: EntityId): string[] | null => {
  if (!chat.encrypted_since || chat.encrypted_until) return null;
  if (chat.type !== 'direct' || !encryptionUserId()) throw new EncryptionUnavailable();
  return [...new Set([String(meId), ...(chat.peer ? [String(chat.peer.id)] : [])])];
};
