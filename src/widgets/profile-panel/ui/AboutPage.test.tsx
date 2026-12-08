import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import AboutPage from './AboutPage';

const mocks = vi.hoisted(() => ({ copyText: vi.fn(async () => true), toast: vi.fn() }));
vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ translations, language: 'en' }) };
});
vi.mock('@/shared/api/versionApi', () => ({
  useGetServerVersionQuery: () => ({ data: { serverVersion: '1.38.0', commit: '3904a3a', apiVersion: '2.1.0-alpha.50', minClientApiVersion: '2.0.0-alpha.1' }, isLoading: false }),
}));
vi.mock('@/shared/lib/copyText', () => ({ copyText: mocks.copyText }));
vi.mock('@/shared/ui/sonner', () => ({ toast: mocks.toast }));
vi.mock('@/shared/lib/appVersion', () => ({ APP_VERSION: '0.6.42', APP_COMMIT: 'c80b061' }));
vi.mock('@/shared/lib/entryScriptHash', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/lib/entryScriptHash')>(),
  entryScriptHash: async () => 'ab'.repeat(32),
}));

it('shows client and server details apart and copies the client details', async () => {
  render(<AboutPage onBack={vi.fn()} />);
  const server = screen.getByRole('heading', { name: 'Server' }).closest('section') as HTMLElement;
  expect(within(server).getByText('1.38.0')).toBeInTheDocument();
  expect(within(server).getByText('2.0.0-alpha.1')).toBeInTheDocument();
  const client = screen.getByRole('heading', { name: 'Client' }).closest('section') as HTMLElement;
  expect(within(client).getByText('Browser')).toBeInTheDocument();
  expect(within(client).getByText('Time zone')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('Client info copied'));
  const [copied] = mocks.copyText.mock.calls[0] as unknown as [string];
  expect(copied).toMatch(/^App version: /);
  expect(copied).toContain('\nRunning as: ');
  expect(copied).not.toContain('1.38.0');
});

it('shows the SHA-256 of the entry script with a link to the release and its hashes', async () => {
  render(<AboutPage onBack={vi.fn()} />);
  const build = screen.getByRole('heading', { name: 'Build check' }).closest('section') as HTMLElement;
  expect(await within(build).findByText('ab'.repeat(32))).toBeInTheDocument();
  expect(within(build).getByText('Entry script this page loads (SHA-256)')).toBeInTheDocument();
  expect(within(build).getByRole('link', { name: 'Release and hashes' })).toHaveAttribute('href', 'https://github.com/myronsi/messenger-front/releases/tag/v0.6.42');
  const client = screen.getByRole('heading', { name: 'Client' }).closest('section') as HTMLElement;
  expect(within(client).getByText('0.6.42')).toBeInTheDocument();
  expect(within(client).getByText('c80b061')).toBeInTheDocument();
});
