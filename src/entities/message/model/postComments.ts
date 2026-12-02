import { createContext } from 'react';
import type { Message } from './types';

export interface PostCommentsHandlers {
  open: (message: Message) => void;
  channelOff: boolean;
}

export const PostCommentsContext = createContext<PostCommentsHandlers | null>(null);

export const showsCommentsButton = (message: Message, channelOff = false) => {
  if (message.comment_count == null || message.is_deleted || message.thread_root_id) return false;
  return message.comment_count > 0 || (message.comments_enabled !== false && !channelOff);
};
