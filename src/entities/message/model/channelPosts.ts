import type { Message } from './types';

export interface ChannelIdentity {
  name: string;
  avatarUrl?: string;
}

const cache = new WeakMap<Message, { key: string; value: Message }>();

export const isChannelPost = (message: Pick<Message, 'is_system' | 'system_event' | 'thread_root_id'>) =>
  !message.is_system && !message.system_event && message.thread_root_id == null;

const asChannel = <T extends Message>(message: T, channel: ChannelIdentity): T => ({
  ...message, sender: channel.name, sender_username: null, avatar_url: channel.avatarUrl, posted_as_channel: true,
});

export const asChannelPost = (message: Message, channel: ChannelIdentity): Message => {
  if (!isChannelPost(message)) return message;
  const key = `${channel.name}\u0000${channel.avatarUrl ?? ''}`;
  const hit = cache.get(message);
  if (hit?.key === key) return hit.value;
  const reply = message.reply_preview;
  const value = {
    ...asChannel(message, channel),
    reply_preview: reply && !reply.sender_id && isChannelPost(reply) ? asChannel(reply, channel) : reply,
  };
  cache.set(message, { key, value });
  return value;
};

export const asChannelPosts = (messages: Message[], channel: ChannelIdentity) => messages.map((message) => asChannelPost(message, channel));
