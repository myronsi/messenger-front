import { fireEvent, render, screen } from '@testing-library/react';
import { longPress } from '@/test/longPress';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import GroupChatHeader from './GroupChatHeader';
import type { GroupTranslations } from './groupChatTypes';

vi.mock('@/shared/ui/AuthenticatedImage', () => ({ AuthenticatedImage: () => <img alt="" /> }));
vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ language: 'en', translations: {
  search: 'Search', back: 'Back', profileRework: { more: 'More' }, appearance: { wallpaper: { menuItem: 'Chat background' } }, channelSettings: { adultLabel: '18+ content' }, channels: { subscribers: { one: '{count} subscriber', few: '{count} subscribers', many: '{count} subscribers', other: '{count} subscribers' } },
} }) }));
const details = vi.hoisted(() => ({ data: undefined as Record<string, unknown> | undefined }));
vi.mock('@/entities/chat', async () => ({
  ...await vi.importActual<typeof import('@/entities/chat')>('@/entities/chat'),
  useGetGroupDetailsQuery: () => ({ data: details.data }),
}));
vi.mock('@/features/calls', () => ({ CallButton: () => <button type="button">Call</button>, OngoingCallBanner: () => <div>Ongoing call</div> }));
vi.mock('@/features/chat-import', () => ({ useChatImportMenu: () => ({ items: null, dialogs: null }), ImportConfirmBanner: () => null, ImportStatusBanner: () => null }));
const older = vi.hoisted(() => ({ targets: [] as unknown[] }));
vi.mock('@/features/chat-cleanup', () => ({ DeleteOlderHost: ({ target }: { target: unknown }) => { older.targets.push(target); return null; } }));

beforeEach(() => { vi.useFakeTimers(); details.data = undefined; older.targets.length = 0; });
afterEach(() => vi.useRealTimers());

it('opens the group search with a long press on the header without opening the profile', () => {
  const onOpenSearch = vi.fn();
  const onOpenProfile = vi.fn();
  render(<GroupChatHeader name="Team" avatar="/a.png" participantCount={3} translations={{ search: 'Search' } as GroupTranslations}
    onBack={vi.fn()} onOpenProfile={onOpenProfile} onOpenSearch={onOpenSearch} />);
  longPress(screen.getByText('Team'));
  expect(onOpenSearch).toHaveBeenCalledOnce();
  expect(onOpenProfile).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Team'));
  expect(onOpenProfile).toHaveBeenCalledOnce();
});

it('shows a lowercase participant count with the right plural form', () => {
  const translations = { participantsCountOne: '{count} participant', participantsCountOther: '{count} participants' } as GroupTranslations;
  const { rerender } = render(<GroupChatHeader name="Team" avatar="/a.png" participantCount={1} translations={translations} onBack={vi.fn()} onOpenProfile={vi.fn()} />);
  expect(screen.getByText('1 participant')).toBeInTheDocument();
  rerender(<GroupChatHeader name="Team" avatar="/a.png" participantCount={4} description="Weekly sync" translations={translations} onBack={vi.fn()} onOpenProfile={vi.fn()} />);
  expect(screen.getByText('4 participants - Weekly sync')).toBeInTheDocument();
});

it('shows no participant count until the group details are loaded', () => {
  const translations = { participantsCountOne: '{count} participant', participantsCountOther: '{count} participants' } as GroupTranslations;
  render(<GroupChatHeader name="Team" avatar="/a.png" description="Weekly sync" translations={translations} onBack={vi.fn()} onOpenProfile={vi.fn()} />);
  expect(screen.queryByText(/participants?/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Weekly sync/)).not.toBeInTheDocument();
});

it('shows the subscriber count of a channel and no call button', () => {
  const translations = { participantsCountOther: '{count} participants' } as GroupTranslations;
  render(<GroupChatHeader name="News" avatar="/a.png" participantCount={1500} channel translations={translations} onBack={vi.fn()} onOpenProfile={vi.fn()} />);
  expect(screen.getByText('1500 subscribers')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Call' })).not.toBeInTheDocument();
  expect(screen.queryByText('Ongoing call')).not.toBeInTheDocument();
});

it('labels an 18+ channel in the header', () => {
  details.data = { chat_id: '5', sensitive: true };
  const translations = { participantsCountOther: '{count} participants' } as GroupTranslations;
  render(<GroupChatHeader name="Late night" avatar="/a.png" participantCount={3} channel translations={translations}
    onBack={vi.fn()} onOpenProfile={vi.fn()} />);
  expect(screen.getByRole('img', { name: '18+ content' })).toHaveTextContent('18+');
});

it('keeps the call button in a group', () => {
  render(<GroupChatHeader name="Team" avatar="/a.png" participantCount={3} translations={{} as GroupTranslations} onBack={vi.fn()} onOpenProfile={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Call' })).toBeInTheDocument();
});

it.each([['owner', true], ['admin', true], ['member', false]])('lets a group %s delete the older messages for everyone: %s', (role, everyone) => {
  details.data = { chat_id: '5', current_user_role: role };
  render(<GroupChatHeader chatId="5" name="Team" avatar="/a.png" translations={{} as GroupTranslations} onBack={vi.fn()} onOpenProfile={vi.fn()} />);
  expect(older.targets[older.targets.length - 1]).toEqual({ chatId: '5', name: 'Team', isGroup: true, isSaved: false, canClearForEveryone: everyone });
});
