import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Message } from '@/entities/message';
import { en } from '@/shared/lang/en';
import GroupReadStatusDialog from './GroupReadStatusDialog';
import type { GroupParticipant } from './GroupProfileTypes';
import { groupPerson, membersById } from './groupPeople';

vi.mock('@/shared/ui/AuthenticatedImage', () => ({ AuthenticatedImage: ({ alt, src }: { alt: string; src: string }) => <img alt={alt} src={src} /> }));

const participant = (id: string, name: string): GroupParticipant => ({ id, username: name.toLowerCase(), display_name: name, avatar_url: `/avatars/${id}.png`, role: 'member' });
const anna = participant('1', 'Anna');
const ben = participant('2', 'Ben');
const carl = participant('3', 'Carl');
const message = (readBy: Message['read_by']) => ({ id: '50', sender_id: '1', read_by: readBy }) as Message;
const avatar = (url?: string | null) => url || '/default.png';

const renderDialog = (readBy: Message['read_by'], participants: GroupParticipant[], open = vi.fn()) => render(
  <GroupReadStatusDialog readStatusMessage={message(readBy)} members={membersById(participants)} unreadParticipants={[carl]}
    translations={{ formerMember: en.formerMember }} getAvatarSrc={avatar} handleOpenUserProfile={open} onClose={vi.fn()} />,
);

const readBySection = () => screen.getByText('Read by').parentElement as HTMLElement;

describe('GroupReadStatusDialog', () => {
  it('shows a reader loaded from history by the group member with that id', () => {
    const open = vi.fn();
    renderDialog([{ user_id: '2', read_at: '2026-12-07T10:00:00Z' }], [anna, ben, carl], open);
    const readers = within(readBySection());
    expect(readers.getByText('Ben')).toBeInTheDocument();
    expect(readers.getByText('@ben')).toBeInTheDocument();
    expect(readers.getByRole('img', { name: 'Ben' })).toHaveAttribute('src', '/avatars/2.png');
    fireEvent.click(readers.getByRole('button'));
    expect(open).toHaveBeenCalledWith('ben');
  });

  it('labels a reader who has left the group and opens no profile', () => {
    const open = vi.fn();
    renderDialog([{ user_id: '9', read_at: '2026-12-07T10:00:00Z' }], [anna, ben, carl], open);
    const row = within(readBySection()).getByRole('button');
    expect(row).toHaveTextContent('Former member');
    expect(row).toBeDisabled();
    expect(within(row).getByRole('img')).toHaveAttribute('src', '/default.png');
    fireEvent.click(row);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('groupPerson', () => {
  it('prefers the current member data and falls back to the fields sent with a live event', () => {
    const members = membersById([ben]);
    expect(groupPerson({ user_id: 2, display_name: 'Old Ben' }, members)).toEqual({ username: 'ben', displayName: 'Ben', avatarUrl: '/avatars/2.png', former: false });
    expect(groupPerson({ user_id: '9', username: 'dora', display_name: 'Dora', avatar_url: '/d.png' }, members))
      .toEqual({ username: 'dora', displayName: 'Dora', avatarUrl: '/d.png', former: false });
    expect(groupPerson({ user_id: '9' }, members)).toEqual({ username: null, displayName: null, avatarUrl: null, former: true });
  });

  it('does not call anyone a former member before the members are loaded', () => {
    expect(groupPerson({ user_id: '2' }, membersById([])).former).toBe(false);
  });
});
