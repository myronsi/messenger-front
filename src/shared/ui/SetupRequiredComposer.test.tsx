import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { askForSetup, closeSetupPrompt, getSetupPrompt, resetSetupPrompt, SETUP_GRACE_MS } from '@/shared/lib/e2eeSetupPrompt';
import { resetE2eeSetupState, setE2eeSetupState } from '@/shared/lib/e2eeSetupState';
import { SetupRequiredGate } from './SetupRequiredComposer';

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations, setLanguage: () => {} }) };
});
vi.mock('@/shared/lib/e2eeFlag', () => ({ isE2eeEnabled: () => true }));

const composer = () => render(<SetupRequiredGate><textarea aria-label="Message" /></SetupRequiredGate>);

describe('SetupRequiredGate', () => {
  beforeEach(() => {
    resetE2eeSetupState();
    resetSetupPrompt();
    setE2eeSetupState('needed');
  });

  it('keeps the composer during the seven days', () => {
    askForSetup(Date.now() - SETUP_GRACE_MS + 60_000);
    composer();
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeInTheDocument();
  });

  it('replaces the composer after the seven days and opens the setup from there', () => {
    askForSetup(Date.now() - SETUP_GRACE_MS);
    closeSetupPrompt();
    composer();
    expect(screen.queryByRole('textbox', { name: 'Message' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Set up' }));
    expect(getSetupPrompt().open).toBe(true);
  });

  it('gives the composer back once the setup is done', () => {
    askForSetup(Date.now() - SETUP_GRACE_MS);
    composer();
    act(() => setE2eeSetupState('done'));
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeInTheDocument();
  });
});
