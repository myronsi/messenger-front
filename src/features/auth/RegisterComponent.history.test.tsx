import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { deriveRecoveryVerifier, parseRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import type { SignupProtection } from '@/shared/auth/signupProtection';
import { samples } from '@/test/samples';
import RegisterComponent from './RegisterComponent';

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations, setLanguage: () => {} }) };
});

vi.mock('./components/PasskeyOffer', () => ({
  PasskeyOffer: ({ onDone, protection }: { onDone: () => void; protection?: unknown }) => (
    <button type="button" data-history={String(Boolean(protection))} onClick={onDone}>Not now</button>
  ),
}));
vi.mock('@/shared/ui/RecoveryKeyReceipt', () => ({
  RecoveryKeyReceipt: ({ onContinue, recoveryKey, note, fileNote, required }: {
    onContinue: () => void; recoveryKey: string; note?: string; fileNote?: string; required?: boolean;
  }) => <>
    <output data-testid="shown-key" data-file-note={fileNote ?? ''} data-required={String(Boolean(required))}>{recoveryKey}</output>
    {note && <p>{note}</p>}
    <button type="button" onClick={onContinue}>I saved it</button>
  </>,
}));

const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

const signUp = (protection: SignupProtection) => {
  render(<RegisterComponent onLoginSuccess={() => {}} onBackToLogin={() => {}} protection={protection} />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'I am at least 13 years old. If I am under 16, a parent or guardian agrees.' }));
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'alex_m' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: samples.strong } });
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
};

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('RegisterComponent with history protection', () => {
  it('makes the recovery key on the device, requires saving it and starts history protection only after that', async () => {
    const fetchMock = vi.fn(() => reply(201, { access_token: 'token' }));
    vi.stubGlobal('fetch', fetchMock);
    const started: Uint8Array[] = [];
    const protection: SignupProtection = {
      start: vi.fn((key: Uint8Array<ArrayBuffer>) => { started.push(new Uint8Array(key)); return Promise.resolve(true); }),
      passkeySalt: () => new Uint8Array(32),
      addPasskey: vi.fn(),
    };
    signUp(protection);
    const shown = await screen.findByTestId('shown-key');
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    const parsed = parseRecoveryKey(shown.textContent ?? '');
    expect(parsed?.kind).toBe('device');
    const key = parsed?.kind === 'device' ? parsed.key : new Uint8Array(0);
    expect(shown).toHaveAttribute('data-required', 'true');
    expect(protection.start).not.toHaveBeenCalled();
    expect(body.recovery_verifier).toBe(await deriveRecoveryVerifier(key));
    const note = 'This key also unlocks your protected message history. It is not sent to the server.';
    expect(screen.getByText(note)).toBeInTheDocument();
    expect(shown).toHaveAttribute('data-file-note', note);
    fireEvent.click(screen.getByRole('button', { name: 'I saved it' }));
    expect(started).toEqual([key]);
    expect(screen.getByRole('button', { name: 'Not now' })).toHaveAttribute('data-history', 'true');
  });

  it('keeps a server-made key and starts nothing when the server still sends one', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(201, { access_token: 'token', recovery_key: 'AAAABBBBCCCCDDDDEEEEFFFFGGGGHHHH' })));
    const protection: SignupProtection = { start: vi.fn(), passkeySalt: () => new Uint8Array(32), addPasskey: vi.fn() };
    signUp(protection);
    const shown = await screen.findByTestId('shown-key');
    expect(shown).toHaveTextContent('AAAABBBBCCCCDDDDEEEEFFFFGGGGHHHH');
    expect(shown).toHaveAttribute('data-required', 'false');
    expect(screen.queryByText(/also unlocks your protected message history/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'I saved it' }));
    expect(protection.start).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Not now' })).toHaveAttribute('data-history', 'false');
  });
});
