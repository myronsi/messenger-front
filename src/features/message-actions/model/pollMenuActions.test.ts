import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import type { Message, SealedPoll } from '@/entities/message';
import { usePollMenuActions } from './pollMenuActions';

const actions = vi.hoisted(() => ({ vote: vi.fn(), takeBack: vi.fn(), close: vi.fn() }));

vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ translations: en, language: 'en' }) }));
vi.mock('@/entities/message', () => ({
  isPollClosed: (poll: { closed_at: string | null }) => !!poll.closed_at,
  requestPollClose: actions.close,
  submitPollVote: actions.vote,
  takeBackSealedVote: actions.takeBack,
}));

const sealed = (extra: Partial<SealedPoll> = {}): SealedPoll => ({
  anonymous: true, quiz: false, close_at: null, closed_at: null, can_close: false, version: 2, total_voters: 1, my_vote: 'v', reveal_key: null,
  votes_visible: true, ...extra,
});

const message = (poll: SealedPoll) => ({
  id: '30', sender: 'Anna', content: '', timestamp: '', type: 'message', read_by: [], sealed_poll: poll,
  encrypted: { algorithm: 'm.megolm.v1.aes-sha2', sender_key: 'k', session_id: 's', ciphertext: 'c', device_id: 'D' },
}) as Message;

const keys = (poll: SealedPoll) => renderHook(() => usePollMenuActions('5', message(poll), vi.fn())).result.current;

beforeEach(() => Object.values(actions).forEach((mock) => mock.mockReset()));

describe('poll menu for sealed polls', () => {
  it('takes a sealed vote back with an empty vote', () => {
    const [takeBack] = keys(sealed());
    expect(takeBack.key).toBe('poll-retract');
    takeBack.onClick();
    expect(actions.takeBack).toHaveBeenCalledWith({ chatId: '5', messageId: '30' }, en.polls);
    expect(actions.vote).not.toHaveBeenCalled();
  });

  it('offers no take-back in a quiz or before voting, and closing only to those who may close', () => {
    expect(keys(sealed({ quiz: true })).map((action) => action.key)).toEqual([]);
    expect(keys(sealed({ my_vote: null, can_close: true })).map((action) => action.key)).toEqual(['poll-close']);
    expect(keys(sealed({ closed_at: '2026-12-06T10:00:00Z', can_close: true }))).toEqual([]);
  });
});
