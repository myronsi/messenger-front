import { describe, expect, it } from 'vitest';
import { deviceLinkItem, linkItem, mergeLinks, type ChatLinkItem } from './chatLinksApi';
import type { Message } from '../model/types';

const message = (content: string) => ({
  id: '9', chat_id: '1', type: 'text', content, created_at: '2026-11-12T10:00:00Z',
  sender: { id: '2', username: 'ann', display_name: 'Ann' },
}) as unknown as Parameters<typeof linkItem>[0];

describe('linkItem', () => {
  it('takes the first web link of the text without trailing punctuation', () => {
    expect(linkItem(message('see https://example.com/a?b=1). thanks'))).toMatchObject({ url: 'https://example.com/a?b=1', sender: 'Ann', senderUsername: 'ann' });
  });

  it('turns a www link into https', () => {
    expect(linkItem(message('go to www.example.org now'))?.url).toBe('https://www.example.org');
  });

  it('skips messages without a link', () => {
    expect(linkItem(message('no link here'))).toBeNull();
  });
});

describe('links of encrypted messages', () => {
  const decrypted = (id: string, text: string, extra: Partial<Message> = {}) => ({
    id, content: '', decrypted_text: text, sender: 'Ann', sender_username: 'ann', timestamp: `t${id}`, type: 'message', read_by: [], ...extra,
  }) as Message;
  const item = (id: string): ChatLinkItem => ({ id, url: `https://e.com/${id}`, text: id, timestamp: '', sender: '', senderUsername: null });

  it('takes the link from the decrypted text', () => {
    expect(deviceLinkItem(decrypted('5', 'look www.example.org!'))).toMatchObject({ id: '5', url: 'https://www.example.org', sender: 'Ann', timestamp: 't5' });
    expect(deviceLinkItem(decrypted('6', 'nothing'))).toBeNull();
    expect(deviceLinkItem(decrypted('7', 'https://e.com', { is_deleted: true }))).toBeNull();
  });

  it('merges device links with server links without duplicates, newest first', () => {
    expect(mergeLinks([item('9'), item('20')], [item('100'), item('9')]).map((link) => link.id)).toEqual(['100', '20', '9']);
  });
});
