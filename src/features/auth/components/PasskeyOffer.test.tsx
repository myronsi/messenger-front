import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/shared/contexts/LanguageProvider';
import { registerPasskey } from '@/shared/api/passkeys';
import { ApiProblem } from '@/shared/api/problem';
import type { SignupProtection } from '@/shared/auth/signupProtection';
import { PasskeyOffer } from './PasskeyOffer';

vi.mock('@simplewebauthn/browser', () => ({ browserSupportsWebAuthn: () => true }));
vi.mock('@/shared/api/passkeys', () => ({ registerPasskey: vi.fn() }));
vi.mock('@/shared/api/client', () => ({
  apiClient: { GET: vi.fn(async () => ({ data: { passkeys_enabled: true } })) },
}));

const added = { credentialId: 'cred-1', prfEnabled: true, prfOutput: null };

const renderOffer = (knownPassword?: string, protection?: SignupProtection, onDone = vi.fn()) => render(
  <LanguageProvider><PasskeyOffer username="maya" knownPassword={knownPassword} onDone={onDone} protection={protection} /></LanguageProvider>,
);

const formOf = (container: HTMLElement) => waitFor(() => {
  const found = container.querySelector('form');
  expect(found).not.toBeNull();
  return found as HTMLFormElement;
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('language', 'en');
  vi.mocked(registerPasskey).mockReset();
});

describe('PasskeyOffer', () => {
  it('uses the password from sign-up instead of asking again', async () => {
    vi.mocked(registerPasskey).mockResolvedValue(added);
    const { container } = renderOffer('Secret-123');
    const form = await formOf(container);
    expect(container.querySelector('#offer-passkey-password')).toBeNull();
    fireEvent.submit(form);
    await waitFor(() => expect(registerPasskey).toHaveBeenCalledWith(expect.objectContaining({ password: 'Secret-123' }), undefined));
  });

  it('adds the new passkey as a history unlock when history protection started at sign-up', async () => {
    const salt = new Uint8Array(32).fill(7);
    const output = new Uint8Array(32).fill(9);
    vi.mocked(registerPasskey).mockResolvedValue({ credentialId: 'cred-1', prfEnabled: true, prfOutput: output });
    let release: (value: boolean) => void = () => undefined;
    const protection: SignupProtection = {
      start: vi.fn(),
      passkeySalt: () => salt,
      addPasskey: vi.fn(() => new Promise<boolean>((resolve) => { release = resolve; })),
    };
    const onDone = vi.fn();
    const { container } = renderOffer('Secret-123', protection, onDone);
    fireEvent.submit(await formOf(container));
    await waitFor(() => expect(protection.addPasskey).toHaveBeenCalledWith({ credentialId: 'cred-1', salt, prfEnabled: true, output }));
    expect(registerPasskey).toHaveBeenCalledWith(expect.objectContaining({ password: 'Secret-123' }), salt);
    expect(onDone).not.toHaveBeenCalled();
    release(false);
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  });

  it('asks for the password when the saved one is refused', async () => {
    vi.mocked(registerPasskey).mockRejectedValue(new ApiProblem(403, null, 'Wrong password'));
    const { container } = renderOffer('Secret-123');
    fireEvent.submit(await formOf(container));
    await waitFor(() => expect(container.querySelector('#offer-passkey-password')).not.toBeNull());
    expect(screen.getByRole('alert')).toHaveTextContent('Wrong password');
  });

  it('asks for the password when none is known', async () => {
    const { container } = renderOffer();
    await waitFor(() => expect(container.querySelector('#offer-passkey-password')).not.toBeNull());
  });
});
