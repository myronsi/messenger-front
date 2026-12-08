import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { notePlainFallback } from '../model/plainFallback';
import { PlainFallbackNotice } from './PlainFallbackNotice';

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en } = await vi.importActual<typeof import('@/shared/lang/en')>('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations: en }) };
});

describe('PlainFallbackNotice', () => {
  it('tells the sender in that chat that the first message went without encryption until they dismiss it', () => {
    render(<><PlainFallbackNotice username="anna" chatName="Ben" /><PlainFallbackNotice username="anna" chatName="carl" /></>);
    expect(screen.queryByTestId('plain-fallback-notice')).not.toBeInTheDocument();

    act(() => notePlainFallback('Anna', 'ben'));
    expect(screen.getByTestId('plain-fallback-notice')).toHaveTextContent(/sent without end-to-end encryption/);
    expect(screen.getAllByTestId('plain-fallback-notice')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(screen.queryByTestId('plain-fallback-notice')).not.toBeInTheDocument();
  });
});
