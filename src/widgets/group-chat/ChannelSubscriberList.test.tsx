import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ChannelSubscriberList from './ChannelSubscriberList';
import type { GroupParticipant } from './GroupProfileTypes';

type Page = { members: { id: string; username: string; display_name: string; avatar_url: null; role: GroupParticipant['role'] }[]; total: number; nextCursor: string | null };
const pages = vi.hoisted(() => ({ byCursor: {} as Record<string, unknown>, calls: [] as unknown[], error: false }));
vi.mock('@/entities/chat', () => ({
  useGetGroupMembersPageQuery: (arg: { after: string }) => {
    pages.calls.push(arg);
    return { data: pages.error ? undefined : pages.byCursor[arg.after], isFetching: false, isError: pages.error, refetch: vi.fn() };
  },
}));
vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en } = await vi.importActual<typeof import('@/shared/lang/en')>('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations: en }) };
});

const member = (id: string, role: GroupParticipant['role'] = 'member') => ({ id, username: `user${id}`, display_name: `User ${id}`, avatar_url: null, role });
const renderRow = (participant: GroupParticipant) => <div key={String(participant.id)} data-testid="row">{participant.display_name}:{participant.role}</div>;

describe('ChannelSubscriberList', () => {
  beforeEach(() => {
    pages.byCursor = {};
    pages.calls = [];
    pages.error = false;
  });

  it('pages through the subscribers with Show more', () => {
    pages.byCursor[''] = { members: [member('1', 'owner'), member('2')], total: 3, nextCursor: 'c1' } satisfies Page;
    pages.byCursor.c1 = { members: [member('3')], total: 3, nextCursor: null } satisfies Page;
    render(<ChannelSubscriberList chatId="31" q="" renderParticipant={renderRow} />);
    expect(screen.getAllByTestId('row').map((row) => row.textContent)).toEqual(['User 1:owner', 'User 2:member']);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(screen.getAllByTestId('row').map((row) => row.textContent)).toEqual(['User 1:owner', 'User 2:member', 'User 3:member']);
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
    expect(pages.calls).toContainEqual({ chatId: '31', q: '', after: 'c1' });
  });

  it('says when no subscriber matches', () => {
    pages.byCursor[''] = { members: [], total: 0, nextCursor: null } satisfies Page;
    render(<ChannelSubscriberList chatId="31" q="zed" renderParticipant={renderRow} />);
    expect(screen.getByText('No subscribers found')).toBeInTheDocument();
  });

  it('offers a retry when the page fails to load', () => {
    pages.error = true;
    render(<ChannelSubscriberList chatId="31" q="" renderParticipant={renderRow} />);
    expect(screen.getByText('Could not load the subscribers.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
