import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import GroupProfileDetailsPanel from './GroupProfileDetailsPanel';
import type { GroupProfileDialogProps } from './GroupProfileTypes';

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en } = await vi.importActual<typeof import('@/shared/lang/en')>('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations: en }) };
});
vi.mock('@/shared/api/goSocket', () => ({ isGoApi: () => true }));
vi.mock('@/shared/lib/e2eeFlag', () => ({ isE2eeEnabled: () => true }));
vi.mock('@/entities/message', () => ({ ProfileBio: ({ text }: { text: string }) => <p data-testid="profile-bio">{text}</p> }));
vi.mock('@/features/chat-cleanup', () => ({ UnencryptedHistoryRow: () => <div data-testid="unencrypted-history-row" /> }));
vi.mock('./GroupRoleHistoryRow', () => ({ default: ({ onOpen }: { onOpen: () => void }) => <button type="button" onClick={onOpen}>Role history</button> }));

const model = (description: string, onDeleteGroup = vi.fn(), group_mode = 'group', extra: Record<string, unknown> = {}) => ({
  chatId: '31', groupDetails: { description, public_name: 'devteam', group_mode, ...extra }, onDeleteGroup,
}) as unknown as GroupProfileDialogProps;

describe('GroupProfileDetailsPanel', () => {
  it('shows members the About text and the role history, but no management or delete', () => {
    render(<GroupProfileDetailsPanel model={model('Daily stand-up at 9')} canDeleteGroup={false} currentRole="member"
      onOpenRoleHistory={vi.fn()} onOpenSharing={vi.fn()} />);
    expect(screen.getByText('About')).toBeInTheDocument();
    expect(screen.getByTestId('profile-bio')).toHaveTextContent('Daily stand-up at 9');
    expect(screen.getByRole('button', { name: 'Role history' })).toBeInTheDocument();
    expect(screen.queryByText('Manage group')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete group/i })).not.toBeInTheDocument();
  });

  it('gives the owner the Manage group list and Delete group', () => {
    const onOpenSharing = vi.fn();
    const onDeleteGroup = vi.fn();
    render(<GroupProfileDetailsPanel model={model('', onDeleteGroup)} canDeleteGroup currentRole="owner"
      onOpenRoleHistory={vi.fn()} onOpenSharing={onOpenSharing} />);
    expect(screen.queryByText('About')).not.toBeInTheDocument();
    expect(screen.getByText('Manage group')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Invite links/ }));
    expect(onOpenSharing).toHaveBeenCalledWith('invites');
    expect(screen.getByRole('button', { name: /@devteam/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /delete group/i }));
    expect(onDeleteGroup).toHaveBeenCalledOnce();
  });

  it('tells a subscriber that a channel is not end-to-end encrypted and hides the role history', () => {
    render(<GroupProfileDetailsPanel model={model('Daily news', vi.fn(), 'channel')} canDeleteGroup={false} currentRole="member"
      onOpenRoleHistory={vi.fn()} onOpenSharing={vi.fn()} />);
    expect(screen.getByTestId('channel-not-encrypted')).toHaveTextContent('Channels are not end-to-end encrypted.');
    expect(screen.queryByRole('button', { name: 'Role history' })).not.toBeInTheDocument();
  });

  it('shows a channel its category and tags and lets the owner open the editor', () => {
    const onOpenSharing = vi.fn();
    render(<GroupProfileDetailsPanel model={model('', vi.fn(), 'channel', { category: 'gaming', tags: ['speedrun'] })} canDeleteGroup
      currentRole="owner" onOpenRoleHistory={vi.fn()} onOpenSharing={onOpenSharing} />);
    expect(screen.getByTestId('channel-category-chip')).toHaveTextContent('Gaming');
    expect(screen.getByTestId('channel-tag-chip')).toHaveTextContent('speedrun');
    fireEvent.click(screen.getByTestId('channel-topics-row'));
    expect(onOpenSharing).toHaveBeenCalledWith('topics');
  });

  it('tells everyone that moderation suspended the channel', () => {
    render(<GroupProfileDetailsPanel model={model('', vi.fn(), 'channel', { suspended: true })} canDeleteGroup={false}
      currentRole="member" onOpenRoleHistory={vi.fn()} onOpenSharing={vi.fn()} />);
    expect(screen.getByTestId('channel-suspended-banner')).toHaveTextContent('Channel suspended.');
  });

  it('hides the category editor from subscribers', () => {
    render(<GroupProfileDetailsPanel model={model('', vi.fn(), 'channel', { category: 'gaming' })} canDeleteGroup={false}
      currentRole="member" onOpenRoleHistory={vi.fn()} onOpenSharing={vi.fn()} />);
    expect(screen.getByTestId('channel-category-chip')).toBeInTheDocument();
    expect(screen.queryByTestId('channel-topics-row')).not.toBeInTheDocument();
  });

  it('gives the channel owner Manage channel, the role history and Delete channel', () => {
    render(<GroupProfileDetailsPanel model={model('', vi.fn(), 'channel')} canDeleteGroup currentRole="owner"
      onOpenRoleHistory={vi.fn()} onOpenSharing={vi.fn()} />);
    expect(screen.getByText('Manage channel')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Role history' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /delete channel/i })).toBeInTheDocument();
    expect(screen.getByTestId('channel-not-encrypted')).toBeInTheDocument();
    expect(screen.queryByTestId('group-encryption-row')).not.toBeInTheDocument();
  });

  it('gives only the owner the encryption switch', () => {
    const { unmount } = render(<GroupProfileDetailsPanel model={model('')} canDeleteGroup currentRole="owner"
      onOpenRoleHistory={vi.fn()} onOpenSharing={vi.fn()} />);
    expect(screen.getByTestId('group-encryption-row')).toHaveTextContent('End-to-end encryptionOff');
    unmount();
    render(<GroupProfileDetailsPanel model={model('')} canDeleteGroup={false} currentRole="admin"
      onOpenRoleHistory={vi.fn()} onOpenSharing={vi.fn()} />);
    expect(screen.queryByTestId('group-encryption-row')).not.toBeInTheDocument();
  });

  it('hides the public name row while the group is encrypted', () => {
    render(<GroupProfileDetailsPanel model={model('', vi.fn(), 'group', { public_name: null, encrypted_since: '2026-12-01T00:00:00Z' })}
      canDeleteGroup currentRole="owner" onOpenRoleHistory={vi.fn()} onOpenSharing={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Invite links/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Public group/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('group-encryption-row')).toHaveTextContent('On');
    expect(screen.getByTestId('unencrypted-history-row')).toBeInTheDocument();
  });
});
