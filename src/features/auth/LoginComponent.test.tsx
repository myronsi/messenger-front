import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { takePasswordSignIn } from '@/shared/auth/passwordSignIn';
import LoginComponent from './LoginComponent';
import { samples } from '@/test/samples';

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations, setLanguage: () => {} }) };
});

const login = vi.hoisted(() => vi.fn());

vi.mock('./api/authApi', () => ({
  useLoginMutation: () => [login, { isLoading: false }],
  useLoginTwoFactorMutation: () => [vi.fn()],
}));
vi.mock('@/shared/auth/session', () => ({ setAccessToken: vi.fn() }));

describe('LoginComponent', () => {
  it('enables sign in only when username and password are filled', () => {
    render(<LoginComponent onLoginSuccess={() => {}} onRegisterClick={() => {}} onRecoverClick={() => {}} />);
    const button = screen.getByRole('button', { name: 'Sign in' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'alex_m' } });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: samples.login } });
    expect(button).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: '  ' } });
    expect(button).toBeDisabled();
  });

  it('marks a password sign-in so that encryption can ask the other devices', async () => {
    login.mockReturnValue({ unwrap: async () => ({ access_token: 'token' }) });
    const onLoginSuccess = vi.fn();
    render(<LoginComponent onLoginSuccess={onLoginSuccess} onRegisterClick={() => {}} onRecoverClick={() => {}} />);
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'alex_m' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: samples.login } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(onLoginSuccess).toHaveBeenCalledWith('alex_m'));
    expect(takePasswordSignIn()).toBe(true);
  });

  it('shows the compact QR code button with a full accessible name', () => {
    render(<LoginComponent onLoginSuccess={() => {}} onRegisterClick={() => {}} onRecoverClick={() => {}} />);
    expect(screen.getByRole('button', { name: 'Sign in with QR code' })).toHaveTextContent('QR code');
  });
});
