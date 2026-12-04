import { describe, expect, it } from 'vitest';
import type { Message } from './types';
import { asChannelPost, asChannelPosts } from './channelPosts';

const post = (fields: Partial<Message> = {}): Message => ({
  id: '1', sender: 'System', content: 'Launch day', timestamp: 't', type: 'message', read_by: [], ...fields,
});
const channel = { name: 'Rust news', avatarUrl: '/c.png' };

describe('asChannelPost', () => {
  it('shows a post as the channel, keeps the real author id and caches the result', () => {
    const unsigned = post();
    const shown = asChannelPost(unsigned, channel);
    expect(shown).toMatchObject({ sender: 'Rust news', avatar_url: '/c.png', sender_username: null, posted_as_channel: true });
    expect(asChannelPost(unsigned, channel)).toBe(shown);
    const own = asChannelPost(post({ sender_id: '7', sender: 'Me', signature: 'Me' }), channel);
    expect(own).toMatchObject({ sender_id: '7', sender: 'Rust news', signature: 'Me' });
  });

  it('leaves comments and system lines alone', () => {
    const comment = post({ thread_root_id: '1', sender_id: '4', sender: 'Bob' });
    const system = post({ is_system: true });
    expect(asChannelPosts([comment, system], channel)).toEqual([comment, system]);
  });

  it('names the channel in a reply to an unsigned post', () => {
    const shown = asChannelPost(post({ reply_to: '0', reply_preview: post({ id: '0' }) }), channel);
    expect(shown.reply_preview).toMatchObject({ sender: 'Rust news', posted_as_channel: true });
  });

  it('follows a renamed channel', () => {
    const unsigned = post();
    asChannelPost(unsigned, channel);
    expect(asChannelPost(unsigned, { name: 'Rust weekly' }).sender).toBe('Rust weekly');
  });
});
