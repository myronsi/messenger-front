import type { EntityId } from '@/shared/api/entityId';
import type { SocketSender } from '@/shared/api/realtime';
import type { Message, ReactionInfo } from './types';
import { burstReaction, type BurstPoint } from './reactionBurst';
import { recordReaction } from './reactionUsage';
import { MAX_OWN_REACTIONS, ownSealedCount, reactionsOf } from './encryptedReactions';

type ReactionTarget = Pick<Message, 'id'> & Partial<Pick<Message, 'chat_id' | 'reactions' | 'encrypted_reactions'>>;

export const hasOwnReaction = (reactions: ReactionInfo[] | null | undefined, userId: EntityId, reaction: string) => (
  !!reactions?.some((item) => String(item.user_id) === String(userId) && item.reaction === reaction)
);

const ownReaction = (reactions: ReactionInfo[], userId: EntityId, reaction: string) => (
  reactions.find((item) => String(item.user_id) === String(userId) && item.reaction === reaction)
);

const removals = (message: ReactionTarget, own: ReactionInfo) => (own.reaction_ids?.length
  ? own.reaction_ids.map((reactionId) => ({ type: 'reaction_remove', message_id: message.id, reaction_id: reactionId }))
  : [{ type: 'reaction_remove', message_id: message.id, reaction: own.reaction }]);

export const toggleReaction = (
  socket: SocketSender | null, message: ReactionTarget, userId: EntityId, reaction: string, origin?: BurstPoint,
): 'added' | 'removed' | 'limit' | null => {
  if (!socket || socket.readyState !== WebSocket.OPEN) return null;
  const own = ownReaction(reactionsOf(message), userId, reaction);
  if (!own && message.encrypted_reactions && ownSealedCount(message, userId) >= MAX_OWN_REACTIONS) return 'limit';
  try {
    const events = own ? removals(message, own) : [{ type: 'reaction_add', message_id: message.id, reaction }];
    for (const event of events) socket.send(JSON.stringify(event));
  } catch {
    return null;
  }
  if (own) return 'removed';
  recordReaction(userId, reaction);
  if (origin) burstReaction(reaction, origin);
  return 'added';
};

export { burstReaction, elementCenter, type BurstPoint } from './reactionBurst';
