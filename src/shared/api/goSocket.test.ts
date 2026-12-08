import { describe, expect, it } from 'vitest';
import type { ServerEvent } from '@myronsi/messenger-api';
import { goClientEvent, goServerEvent } from './goSocket';

const error = (clientTempId?: string) => ({
  type: 'error', event_id: '1', chat_id: '5', data: { code: 'validation_failed', message: 'data does not match the typing event' },
  ...(clientTempId === undefined ? {} : { client_temp_id: clientTempId }),
}) as ServerEvent;

describe('goServerEvent errors', () => {
  it('keeps the field that caused a refused send', () => {
    const refused = { type: 'error', event_id: '1', chat_id: '5', client_temp_id: 'v-1', data: { code: 'forbidden', message: 'no', field: 'voice_video_messages' } };
    expect(goServerEvent(refused as ServerEvent, '5')).toMatchObject({ type: 'error', message_id: 'v-1', field: 'voice_video_messages' });
  });

  it('ignores an error without client_temp_id, which only answers a typing event', () => {
    expect(goServerEvent(error(), '5')).toBeNull();
  });

  it('still reports errors of messages and operations', () => {
    expect(goServerEvent(error('c-1'), '5')).toEqual({ type: 'error', message: 'data does not match the typing event', message_id: 'c-1', code: 'validation_failed' });
    expect(goServerEvent(error('op:1'), '5')).toEqual({ type: 'error', message: 'data does not match the typing event', operation_error: true, code: 'validation_failed' });
  });

  it('names the refused operation from the id it was sent with', () => {
    const sent = goClientEvent({ type: 'reaction_add', message_id: 9, reaction: '👍' }, '5');
    const id = 'client_temp_id' in sent ? String(sent.client_temp_id) : '';
    expect(id).toMatch(/^op:reaction_add:[0-9a-f-]{36}$/);
    expect(id.length).toBeLessThanOrEqual(64);
    expect(goServerEvent(error(id), '5')).toMatchObject({ type: 'error', operation_error: true, operation: 'reaction_add' });
  });
});

describe('goServerEvent poll updates', () => {
  it('passes the new poll of the message on', () => {
    const poll = {
      question: 'Lunch?', options: [{ text: 'Pizza', voter_count: 1 }], multiple_answers: false, anonymous: true, quiz: false, explanation: null,
      close_at: null, closed_at: null, total_voters: 1, my_votes: [], can_close: false, version: 2,
    };
    const event = { type: 'poll_updated', event_id: '1', chat_id: '5', data: { message_id: '30', poll } } as ServerEvent;
    expect(goServerEvent(event, '5')).toEqual({ type: 'poll_updated', message_id: '30', poll });
    expect(goServerEvent(event, '6')).toBeNull();
  });
});

describe('goServerEvent poll counts', () => {
  it('passes the merged counts of a channel poll on and drops a malformed frame', () => {
    const data = { message_id: '30', version: 812, total_voters: 811, option_counts: [520, 291] };
    const event = { type: 'poll_counts', event_id: '1', chat_id: '5', data } as ServerEvent;
    expect(goServerEvent(event, '5')).toEqual({ type: 'poll_counts', ...data });
    expect(goServerEvent(event, '6')).toBeNull();
    const broken = { ...event, data: { ...data, option_counts: ['520'] } } as unknown as ServerEvent;
    expect(goServerEvent(broken, '5')).toBeNull();
  });
});

describe('goServerEvent post stats', () => {
  it('passes the stats of the chat on', () => {
    const items = [{ message_id: '7', view_count: 1284, reaction_counts: [{ emoji: '👍', count: 57 }] }];
    const event = { type: 'post_stats', event_id: '1', chat_id: '5', data: { items } } as ServerEvent;
    expect(goServerEvent(event, '5')).toEqual({ type: 'post_stats', items });
    expect(goServerEvent(event, '6')).toBeNull();
  });
});

describe('goClientEvent encrypted text', () => {
  const envelope = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'd' };

  it('sends the envelope and mentions instead of content', () => {
    expect(goClientEvent({ type: 'message', client_temp_id: -1, reply_to: 7, encrypted: envelope, mentions: [42] }, 'chat-1')).toEqual({
      type: 'message', chat_id: 'chat-1', client_temp_id: '-1', data: { type: 'text', encrypted: envelope, mentions: ['42'], reply_to: '7' },
    });
    expect(goClientEvent({ type: 'edit', message_id: 9, encrypted: envelope, franking_commitment: 'commit' }, 'chat-1'))
      .toMatchObject({ data: { message_id: '9', encrypted: envelope, franking_commitment: 'commit' } });
    expect(JSON.stringify(goClientEvent({ type: 'edit', message_id: 9, encrypted: envelope }, 'chat-1'))).not.toContain('content');
  });
});

describe('goServerEvent sealed polls', () => {
  it('passes a sealed poll update on without a plain poll', () => {
    const sealed = {
      anonymous: true, quiz: false, close_at: null, closed_at: null, can_close: false, version: 3, total_voters: 2, my_vote: null, reveal_key: null,
      votes_visible: true,
    };
    const event = { type: 'poll_updated', event_id: '1', chat_id: '5', data: { message_id: '30', sealed_poll: sealed } } as ServerEvent;
    expect(goServerEvent(event, '5')).toEqual({ type: 'poll_updated', message_id: '30', poll: undefined, sealed_poll: sealed });
  });
});
