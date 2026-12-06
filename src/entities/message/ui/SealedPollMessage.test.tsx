import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import { decodeVote, openVote } from '@/shared/e2eePolls/pollVote';
import { pollKeyBytes, sealPoll, sealVote, maskOf, type PollSeal } from '@/shared/e2eePolls';
import { resetEncryptedTextCache, setEncryptedTextProvider, type EncryptedTextProvider, type EnvelopeText } from '@/shared/lib/encryptedText';
import type { Message } from '../model/types';
import type { SealedPoll } from '../model/richTypes';
import { MessageChatContext } from '../model/messageChat';
import { SealedPollMessage } from './SealedPollMessage';

const api = vi.hoisted(() => ({ vote: vi.fn(), votes: vi.fn(), voters: vi.fn() }));

vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ translations: en, language: 'en' }) }));
vi.mock('@/shared/ui/AuthenticatedImage', () => ({ AuthenticatedImage: () => <img alt="" /> }));
vi.mock('../api/sealedPollApi', () => ({
  voteSealedPoll: (...args: unknown[]) => api.vote(...args),
  fetchSealedVotes: (...args: unknown[]) => api.votes(...args),
}));
vi.mock('../api/pollApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('../api/pollApi')>(),
  fetchVotersById: (...args: unknown[]) => api.voters(...args),
}));

let read: EnvelopeText = { kind: 'waiting' };
let messageId = 100;

const provider: EncryptedTextProvider = {
  ownUserId: () => '1',
  encrypt: vi.fn(),
  read: async () => read as Exclude<EnvelopeText, { kind: 'reading' | 'unavailable' }>,
  subscribe: () => () => undefined,
};

const sealed = (extra: Partial<SealedPoll> = {}): SealedPoll => ({
  anonymous: false, quiz: false, close_at: null, closed_at: null, can_close: false, version: 1, total_voters: null,
  my_vote: null, reveal_key: null, votes_visible: false, ...extra,
});

const show = (poll: PollSeal | null, state: SealedPoll) => {
  messageId += 1;
  read = poll ? { kind: 'text', text: poll.content.body, confirmed: true, content: { ...poll.content } } : { kind: 'waiting' };
  const message: Message = {
    id: String(messageId), sender: 'Anna', sender_id: '2', chat_id: '5', content: '', timestamp: '2026-12-06T10:00:00Z', type: 'message', read_by: [],
    encrypted: { algorithm: 'm.megolm.v1.aes-sha2', sender_key: 'k', session_id: 's', ciphertext: `c${messageId}`, device_id: 'D' }, sealed_poll: state,
  } as Message;
  render(<MessageChatContext.Provider value="5"><SealedPollMessage message={message} sealed={state} isMine={false} /></MessageChatContext.Provider>);
  return message;
};

const lunch = (extra: Parameters<typeof sealPoll>[0] extends infer T ? Partial<T> : never = {}) => sealPoll({
  question: 'Lunch?', options: ['Pizza', 'Soup', 'Salad'], multiple_answers: false, anonymous: false, ...extra,
});

beforeEach(() => {
  api.vote.mockReset();
  api.votes.mockReset();
  api.voters.mockReset();
  resetEncryptedTextCache();
  setEncryptedTextProvider(provider);
});
afterEach(() => setEncryptedTextProvider(null));

describe('SealedPollMessage', () => {
  it('waits for the key while the poll cannot be read', async () => {
    show(null, sealed());
    expect(await screen.findByText(en.encryptedWaiting)).toBeInTheDocument();
    expect(screen.queryByTestId('poll-message')).not.toBeInTheDocument();
  });

  it('seals a vote with the voter id and keeps results hidden before voting', async () => {
    const poll = await lunch();
    const answer = sealed({ version: 2, my_vote: 'x', votes_visible: true });
    api.vote.mockResolvedValue(answer);
    api.votes.mockResolvedValue({ visible: true, version: 2, total_voters: 1, reveal_key: null, votes: [] });
    const listener = vi.fn();
    window.addEventListener('messenger:poll-updated', listener);
    show(poll, sealed());
    expect(await screen.findByText('Lunch?')).toBeInTheDocument();
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
    expect(api.votes).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: 'Soup' })); });
    await waitFor(() => expect(listener).toHaveBeenCalled());
    const [chatId, id, ciphertext] = api.vote.mock.calls[0] as [string, string, string];
    expect([chatId, id]).toEqual(['5', String(messageId)]);
    expect([107, 108]).toContain(ciphertext.length);
    const plain = decodeVote((await openVote(pollKeyBytes(poll.content.poll_key), ciphertext))!, true);
    expect(plain).toMatchObject({ mask: 2, voterId: '1' });
    expect((listener.mock.calls[0][0] as CustomEvent).detail).toEqual({ chatId: '5', messageId: String(messageId), sealed: answer });
    window.removeEventListener('messenger:poll-updated', listener);
  });

  it('counts the visible votes on the device and shows the own choice', async () => {
    const poll = await lunch();
    const key = pollKeyBytes(poll.content.poll_key);
    const mine = await sealVote(key, { mask: maskOf([0]), counter: 5, voterId: '1' });
    api.votes.mockResolvedValue({
      visible: true, version: 4, total_voters: 4, reveal_key: null, votes: [
        { voter_id: '1', ciphertext: mine, version: 1 },
        { voter_id: '2', ciphertext: await sealVote(key, { mask: maskOf([0]), counter: 5, voterId: '2' }), version: 2 },
        { voter_id: '3', ciphertext: await sealVote(key, { mask: maskOf([2]), counter: 5, voterId: '3' }), version: 3 },
        { voter_id: '4', ciphertext: await sealVote(key, { mask: maskOf([1]), counter: 5, voterId: '9' }), version: 4 },
      ],
    });
    api.voters.mockResolvedValue({ items: [{ id: '1', username: 'me', display_name: 'Me' }, { id: '2', username: 'anna', display_name: 'Anna' }], next_cursor: null });
    show(poll, sealed({ version: 4, total_voters: 4, my_vote: mine, votes_visible: true }));
    expect(await screen.findByText('67%')).toBeInTheDocument();
    expect(screen.getByText('33%')).toBeInTheDocument();
    expect(screen.getByTestId('poll-footer')).toHaveTextContent('3 votes');
    expect(api.votes).toHaveBeenCalledWith('5', String(messageId), 0);
    await act(async () => { fireEvent.click(screen.getAllByTestId('poll-option')[0]); });
    expect(api.voters).toHaveBeenCalledWith(['1', '2'], null);
    expect(await screen.findByText('Anna')).toBeInTheDocument();
  });

  it('opens the quiz answer with the reveal key and grades the votes', async () => {
    const poll = await lunch({ anonymous: true, quiz: { correct_option: 1, explanation: 'Warm and light' } });
    const key = pollKeyBytes(poll.content.poll_key);
    const mine = await sealVote(key, { mask: maskOf([0]), counter: 5, voterId: null });
    api.votes.mockResolvedValue({
      visible: true, version: 2, total_voters: 2, reveal_key: poll.sealedPoll.reveal_key, votes: [
        { slot: 'a', ciphertext: mine, version: 1 },
        { slot: 'b', ciphertext: await sealVote(key, { mask: maskOf([1]), counter: 5, voterId: null }), version: 2 },
      ],
    });
    show(poll, sealed({ anonymous: true, quiz: true, version: 2, my_vote: mine, votes_visible: true, reveal_key: poll.sealedPoll.reveal_key! }));
    expect(await screen.findByText('Warm and light')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Soup, ${en.polls.correct}` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Pizza, ${en.polls.wrong}` })).toBeInTheDocument();
  });

  it('shows no answer before the reveal key arrives', async () => {
    const poll = await lunch({ quiz: { correct_option: 1, explanation: 'Warm and light' } });
    show(poll, sealed({ quiz: true }));
    expect(await screen.findByText('Lunch?')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole('radio')).toHaveLength(3));
    expect(screen.queryByText('Warm and light')).not.toBeInTheDocument();
  });

  it('marks content that is not a valid poll as unreadable', async () => {
    const poll = await lunch();
    show({ ...poll, content: { ...poll.content, options: ['only one'] } }, sealed());
    expect(await screen.findByText(en.encryptedFailed)).toBeInTheDocument();
  });
});
