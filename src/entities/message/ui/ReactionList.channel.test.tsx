import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import ReactionList from './ReactionList';

vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ translations: en, language: 'en' }) }));

const counts = [{ emoji: '🔥', count: 1284 }, { emoji: '👍', count: 57 }, { emoji: '😂', count: 1 }];

const setup = (own = [{ user_id: '1', reaction: '👍' }]) => {
  const send = vi.fn();
  const wsRef = { current: { readyState: WebSocket.OPEN, send } as unknown as WebSocket };
  render(<ReactionList reactions={own} counts={counts} messageId="99" userId="1" isMine={false} wsRef={wsRef} />);
  return send;
};

describe('ReactionList in a channel', () => {
  it('shows every count, most first', () => {
    setup();
    const chips = screen.getAllByRole('button');
    expect(chips.map((chip) => chip.getAttribute('data-reaction'))).toEqual(['🔥', '👍', '😂']);
    expect(chips.map((chip) => chip.textContent)).toEqual(['🔥1.2K', '👍57', '😂1']);
  });

  it('highlights only my own reaction', () => {
    setup();
    expect(screen.getByRole('button', { name: /👍/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /🔥/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('removes my reaction and adds another one', () => {
    const send = setup();
    fireEvent.click(screen.getByRole('button', { name: /👍/ }));
    fireEvent.click(screen.getByRole('button', { name: /🔥/ }));
    expect(send.mock.calls.map(([payload]) => JSON.parse(payload))).toEqual([
      { type: 'reaction_remove', message_id: '99', reaction: '👍' },
      { type: 'reaction_add', message_id: '99', reaction: '🔥' },
    ]);
  });

  it('never offers the people list', () => {
    setup();
    expect(screen.getByRole('button', { name: /🔥/ })).toHaveAttribute('title', 'Click to toggle.');
  });

  it('shows nothing when nobody reacted', () => {
    const wsRef = { current: null };
    const { container } = render(<ReactionList reactions={[]} counts={[]} messageId="99" userId="1" isMine={false} wsRef={wsRef} />);
    expect(container).toBeEmptyDOMElement();
  });
});
