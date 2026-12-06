import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isE2eeOnboardingStopped, setE2eeOnboarding } from '@/shared/lib/e2eeOnboarding';
import { GroupEncryptionRow } from './GroupEncryptionRow';
import { SetupNeededComposer } from './SetupNeededComposer';

const api = vi.hoisted(() => ({ preview: vi.fn(), turnOn: vi.fn(), switchOff: vi.fn(), openSetup: vi.fn() }));

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations }) };
});
vi.mock('@/shared/lib/useOpenEncryptionSetup', () => ({ useOpenEncryptionSetup: () => api.openSetup }));
vi.mock('../model/groupEncryptionApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('../model/groupEncryptionApi')>(),
  previewGroupEncryption: api.preview,
  turnOnGroupEncryption: api.turnOn,
  switchToLargeGroup: api.switchOff,
}));

const refused = (code: string, status = 409) => Object.assign(new Error('refused'), { status, data: { code } });
const onChanged = vi.fn();
const openRow = (group: { encrypted_since?: string | null; encrypted_until?: string | null } = {}) => {
  render(<GroupEncryptionRow chatId="7" group={group} onChanged={onChanged} />);
  fireEvent.click(screen.getByTestId('group-encryption-row'));
};

beforeEach(() => {
  vi.clearAllMocks();
  setE2eeOnboarding('open');
});

describe('turning on encryption for an existing group', () => {
  it('shows the counts and the one-way warning, then switches', async () => {
    api.preview.mockResolvedValue({ member_count: 480, not_ready_count: 3, allowed: true });
    api.turnOn.mockResolvedValue({ encrypted_since: '2026-12-06T10:00:00Z' });
    openRow();
    expect(screen.getByTestId('group-encryption-row')).toHaveTextContent('Off');
    expect(await screen.findByTestId('group-encryption-members')).toHaveTextContent('Members: 480');
    expect(screen.getByTestId('group-encryption-not-ready')).toHaveTextContent('Not set up yet: 3.');
    expect(screen.getByText(/This can't be undone/)).toBeInTheDocument();
    expect(api.preview).toHaveBeenCalledWith('7');
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(screen.queryByTestId('group-encryption-dialog')).not.toBeInTheDocument());
    expect(api.turnOn).toHaveBeenCalledWith('7');
    expect(onChanged).toHaveBeenCalled();
  });

  it.each([
    ['limit_reached', 'Encryption works for groups of up to 500 members.'],
    ['chat_public', 'Remove the public name first.'],
    ['conflict', 'switched to a large group'],
    ['e2ee_not_ready', 'Set up encryption on your account first.'],
  ])('explains a %s refusal and offers no switch', async (reason, text) => {
    api.preview.mockResolvedValue({ member_count: 4, not_ready_count: 0, allowed: false, reason });
    openRow();
    expect(await screen.findByTestId('group-encryption-refusal')).toHaveTextContent(text);
    expect(screen.queryByRole('button', { name: 'Turn on' })).not.toBeInTheDocument();
  });

  it('sends an owner without setup to setup', async () => {
    api.preview.mockResolvedValue({ member_count: 4, not_ready_count: 0, allowed: false, reason: 'e2ee_not_ready' });
    openRow();
    fireEvent.click(await screen.findByRole('button', { name: 'Set up' }));
    expect(api.openSetup).toHaveBeenCalled();
  });

  it('explains a refusal that arrives with the switch itself', async () => {
    api.preview.mockResolvedValue({ member_count: 4, not_ready_count: 0, allowed: true });
    api.turnOn.mockRejectedValue(refused('chat_public'));
    openRow();
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    expect(await screen.findByTestId('group-encryption-refusal')).toHaveTextContent('Remove the public name first.');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('offers no switch while the operator has stopped encryption setup', () => {
    setE2eeOnboarding('stopped');
    openRow();
    expect(screen.getByTestId('group-encryption-refusal')).toHaveTextContent('Encryption for groups is paused. Try again later.');
    expect(screen.queryByRole('button', { name: 'Turn on' })).not.toBeInTheDocument();
    expect(api.preview).not.toHaveBeenCalled();
  });

  it('turns a stop that arrives with the switch itself into the paused notice', async () => {
    api.preview.mockResolvedValue({ member_count: 4, not_ready_count: 0, allowed: true });
    api.turnOn.mockRejectedValue(refused('e2ee_onboarding_closed', 403));
    openRow();
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    expect(await screen.findByTestId('group-encryption-refusal')).toHaveTextContent('Encryption for groups is paused.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn on' })).not.toBeInTheDocument();
    expect(isE2eeOnboardingStopped()).toBe(true);
    expect(onChanged).not.toHaveBeenCalled();
  });
});

describe('switching an encrypted group to a large group', () => {
  it('warns and switches', async () => {
    api.switchOff.mockResolvedValue({});
    openRow({ encrypted_since: '2026-12-01T00:00:00Z' });
    expect(screen.getByText(/new members will not read the encrypted messages from before/)).toBeInTheDocument();
    expect(api.preview).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Switch to large group' }));
    await waitFor(() => expect(api.switchOff).toHaveBeenCalledWith('7'));
    expect(onChanged).toHaveBeenCalled();
  });

  it('only explains a group that was switched off before', () => {
    openRow({ encrypted_since: '2026-12-01T00:00:00Z', encrypted_until: '2026-12-02T00:00:00Z' });
    expect(screen.getByTestId('group-encryption-row')).toHaveTextContent('Large group');
    expect(screen.getByText("This group was switched to a large group and can't be encrypted again.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Switch to large group' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn on' })).not.toBeInTheDocument();
  });
});

describe('composer of a member without setup', () => {
  it('explains the switch and opens setup', () => {
    render(<SetupNeededComposer />);
    expect(screen.getByTestId('setup-needed-composer')).toHaveTextContent('This group is now end-to-end encrypted. Set up encryption to keep reading and writing');
    fireEvent.click(screen.getByRole('button', { name: 'Set up' }));
    expect(api.openSetup).toHaveBeenCalled();
  });
});
