import { describe, expect, it } from 'vitest';
import type { MessagePoll, SealedPoll } from './richTypes';
import { applyPollCounts, applySealedPollUpdate } from './pollUpdates';

const poll = (version: number): MessagePoll => ({
  question: 'Tabs or spaces?', options: [{ text: 'Tabs', voter_count: 4 }, { text: 'Spaces', voter_count: 6 }], multiple_answers: false,
  anonymous: true, quiz: false, explanation: null, close_at: null, closed_at: null, total_voters: 10, my_votes: [1], can_close: false, version,
});

describe('applyPollCounts', () => {
  it('sets the new counts and version but keeps my votes', () => {
    const items = [{ id: '1' }, { id: '2', poll: poll(10) }];
    const next = applyPollCounts(items, '2', { version: 14, total_voters: 14, option_counts: [5, 9] });
    expect(next[0]).toBe(items[0]);
    expect(next[1].poll).toMatchObject({ version: 14, total_voters: 14, my_votes: [1], can_close: false });
    expect(next[1].poll?.options.map((option) => option.voter_count)).toEqual([5, 9]);
  });

  it('ignores counts that are not newer than the poll the client has', () => {
    const items = [{ id: '2', poll: poll(14) }];
    expect(applyPollCounts(items, '2', { version: 14, total_voters: 99, option_counts: [50, 49] })).toBe(items);
    expect(applyPollCounts(items, '2', { version: 12, total_voters: 1, option_counts: [1, 0] })).toBe(items);
  });

  it('leaves other messages and messages without a poll alone', () => {
    const items = [{ id: '2' }];
    expect(applyPollCounts(items, '2', { version: 20, total_voters: 1, option_counts: [1, 0] })).toBe(items);
    expect(applyPollCounts(items, '3', { version: 20, total_voters: 1, option_counts: [1, 0] })).toBe(items);
  });
});

describe('applySealedPollUpdate', () => {
  const sealed = (version: number, extra: Partial<SealedPoll> = {}): SealedPoll => ({
    anonymous: true, quiz: false, close_at: null, closed_at: null, can_close: false, version, total_voters: null, my_vote: null, reveal_key: null,
    votes_visible: false, ...extra,
  });

  it('keeps the newest sealed poll of the message and leaves the rest alone', () => {
    const items = [{ id: '1' }, { id: '2', sealed_poll: sealed(3) }];
    const next = applySealedPollUpdate(items, '2', sealed(4, { votes_visible: true, my_vote: 'v' }));
    expect(next[0]).toBe(items[0]);
    expect(next[1].sealed_poll).toMatchObject({ version: 4, votes_visible: true, my_vote: 'v' });
    expect(applySealedPollUpdate(next, '2', sealed(4))).toBe(next);
    expect(applySealedPollUpdate(next, '2', sealed(2))).toBe(next);
    expect(applySealedPollUpdate(items, '1', sealed(9))).toBe(items);
  });
});
