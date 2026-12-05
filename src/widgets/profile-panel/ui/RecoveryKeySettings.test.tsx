import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en/bundle';
import { RecoveryKeySettings } from './RecoveryKeySettings';

const status = { exists: true, kind: 'server' as 'server' | 'device' | null, created_at: null, locked_until: null };

vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ language: 'en', translations: en }) }));
vi.mock('@/features/profile', () => ({
  useGetCurrentUserQuery: () => ({ data: { username: 'alice' } }),
  useGetRecoveryKeyStatusQuery: () => ({ data: status, error: undefined }),
  useGetSecuritySettingsQuery: () => ({ data: { two_factor_enabled: false } }),
  recoveryApi: { util: { invalidateTags: (tags: string[]) => ({ type: 'invalidate', tags }) } },
}));
vi.mock('@/shared/api/client', () => ({ apiClient: { POST: vi.fn() } }));
vi.mock('@/shared/hooks/redux', () => ({ useAppDispatch: () => vi.fn() }));

describe('RecoveryKeySettings', () => {
  beforeEach(() => { status.kind = 'server'; });

  it('offers to replace a key the server made', () => {
    render(<RecoveryKeySettings />);
    expect(screen.getByText(new RegExp(en.securityPage.keyReplaceHint))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: en.securityPage.keyReplace })).toBeInTheDocument();
  });

  it('keeps a device key, because a server key would lock the protected history', () => {
    status.kind = 'device';
    render(<RecoveryKeySettings />);
    expect(screen.getByText(/also unlocks your protected message history/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: en.securityPage.keyReplace })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(en.securityPage.currentPassword)).not.toBeInTheDocument();
  });
});
