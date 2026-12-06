import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { resetE2eeSetupState, setE2eeSetupState, startSetupToJoin } from '@/shared/lib/e2eeSetupState';
import { toast } from '@/shared/ui/sonner';
import { GroupJoinCard } from './GroupJoinCard';

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations }) };
});
vi.mock('@/shared/ui/sonner', () => ({ toast: vi.fn() }));
const join = vi.hoisted(() => vi.fn());
vi.mock('@/entities/group', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/entities/group')>(), useJoinGroupMutation: () => [join, { isLoading: false }],
}));

const Where = () => {
  const location = useLocation();
  return <p data-testid="where">{location.pathname} {JSON.stringify(location.state)}</p>;
};

const group = { name: 'Hikers', public_name: 'hikers', description: 'Weekend trips', avatar_url: null, member_count: 3, group_mode: 'group' as const };
const renderCard = (props: Partial<Parameters<typeof GroupJoinCard>[0]> = {}) => render(
  <MemoryRouter initialEntries={['/join/x']}><GroupJoinCard preview={{ group, chat_id: null }} token="tok" {...props} /><Where /></MemoryRouter>,
);
const failure = (status: number, code?: string) => ({ unwrap: () => Promise.reject({ status, data: code ? { code } : {} }) });

beforeEach(() => {
  vi.clearAllMocks();
  resetE2eeSetupState();
});

describe('GroupJoinCard', () => {
  it('shows the category and tags of a public channel', () => {
    renderCard({ preview: { group: { ...group, group_mode: 'channel', category: 'travel', tags: ['hiking', 'alps'] }, chat_id: null } });
    expect(screen.getByTestId('channel-category-chip')).toHaveTextContent('Travel');
    expect(screen.getAllByTestId('channel-tag-chip').map((chip) => chip.textContent)).toEqual(['hiking', 'alps']);
    expect(screen.queryByTestId('adult-badge')).not.toBeInTheDocument();
  });

  it('labels an 18+ channel', () => {
    renderCard({ preview: { group: { ...group, group_mode: 'channel', sensitive: true }, chat_id: null } });
    expect(screen.getByRole('img', { name: '18+ content' })).toBeInTheDocument();
  });

  it('joins by invite and opens the group chat', async () => {
    join.mockReturnValue({ unwrap: () => Promise.resolve({ id: '9', name: 'Hikers' }) });
    renderCard();
    expect(screen.getByText('@hikers')).toBeInTheDocument();
    expect(screen.getByText('3 members')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Join group' }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/chat/9'));
    expect(screen.getByTestId('where')).toHaveTextContent('"type":"group"');
    expect(join).toHaveBeenCalledWith({ token: 'tok' });
    expect(toast).toHaveBeenCalledWith('You joined Hikers');
  });

  it('joins a public group by name', async () => {
    join.mockReturnValue({ unwrap: () => Promise.resolve({ id: '9', name: 'Hikers' }) });
    renderCard({ token: undefined, name: 'hikers' });
    fireEvent.click(screen.getByRole('button', { name: 'Join group' }));
    await waitFor(() => expect(join).toHaveBeenCalledWith({ name: 'hikers' }));
  });

  it('opens the chat for a member without joining again', () => {
    renderCard({ preview: { group, chat_id: '4' } });
    expect(screen.getByText('You are already a member.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open chat' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/chat/4');
    expect(join).not.toHaveBeenCalled();
  });

  it.each([
    [403, undefined, 'You were removed from this group and cannot join it again.'],
    [403, 'account_restricted', 'Your account cannot join groups by link right now.'],
    [429, undefined, 'You joined too many groups. Try again later.'],
    [404, undefined, 'This invite link does not work'],
    [500, undefined, 'Could not join. Try again.'],
  ])('explains a %i %s refusal', async (status, code, message) => {
    join.mockReturnValue(failure(status, code));
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Join group' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByTestId('where')).toHaveTextContent('/join/x');
  });
});

describe('GroupJoinCard for an end-to-end encrypted group', () => {
  const encrypted = { group: { ...group, encrypted: true }, chat_id: null };
  const finishSetup = () => act(() => {
    startSetupToJoin();
    setE2eeSetupState('done');
  });

  it('shows the encrypted badge', () => {
    renderCard({ preview: encrypted });
    expect(screen.getByTestId('encrypted-badge')).toHaveTextContent('End-to-end encrypted');
  });

  it('runs setup first when this device has none, then joins', async () => {
    setE2eeSetupState('needed');
    join.mockReturnValue({ unwrap: () => Promise.resolve({ id: '9', name: 'Hikers' }) });
    renderCard({ preview: encrypted });
    fireEvent.click(screen.getByRole('button', { name: 'Join group' }));
    expect(join).not.toHaveBeenCalled();
    finishSetup();
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/chat/9'));
    expect(join).toHaveBeenCalledTimes(1);
  });

  it('asks for setup when the server answers e2ee_not_ready and retries after it', async () => {
    join.mockReturnValueOnce(failure(409, 'e2ee_not_ready')).mockReturnValue({ unwrap: () => Promise.resolve({ id: '9', name: 'Hikers' }) });
    renderCard({ preview: encrypted });
    fireEvent.click(screen.getByRole('button', { name: 'Join group' }));
    await waitFor(() => expect(join).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    finishSetup();
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/chat/9'));
    expect(join).toHaveBeenCalledTimes(2);
  });

  it('names the encrypted member cap when the group is full', async () => {
    join.mockReturnValue(failure(409, 'limit_reached'));
    renderCard({ preview: encrypted });
    fireEvent.click(screen.getByRole('button', { name: 'Join group' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Encrypted groups have up to 1,000 members');
  });
});
