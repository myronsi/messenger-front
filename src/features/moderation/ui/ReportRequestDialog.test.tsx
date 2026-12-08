import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnvelopeText } from '@/shared/lib/encryptedText';
import { ReportRequestDialog } from './ReportRequestDialog';

const mocks = vi.hoisted(() => ({ report: vi.fn(), toast: vi.fn(), peek: vi.fn() }));

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en } = await vi.importActual<typeof import('@/shared/lang/en')>('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations: en }) };
});
vi.mock('@/shared/ui/sonner', () => ({ toast: mocks.toast }));
vi.mock('@/shared/lib/encryptedText', async () => ({
  ...await vi.importActual<typeof import('@/shared/lib/encryptedText')>('@/shared/lib/encryptedText'),
  peekEnvelope: mocks.peek,
}));
vi.mock('../api/moderationApi', () => ({ useReportRequestMutation: () => [mocks.report, { isLoading: false }] }));

const KEY = 'K'.repeat(43);
const result = (value: Promise<unknown>) => ({ unwrap: () => value });
const failure = (error: unknown) => ({ unwrap: () => Promise.reject(error) });
const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'c2VhbGVk', session_id: 's', sender_key: 'k', device_id: 'd' };
const read = { chatId: '77', senderId: '2', messageId: 'request-5', sentAt: '2026-12-06T08:00:00Z', envelope };
const plain = { kind: 'request' as const, requestId: '5', name: 'Eve' };
const encrypted = { ...plain, read, commitment: 'c' };
const refusal = { status: 422, data: { code: 'validation_failed', errors: [{ field: 'franked', message: 'does not check out' }] } };

const open = (request: typeof plain | typeof encrypted, onClose = vi.fn()) => {
  render(<ReportRequestDialog request={request} onClose={onClose} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Spam' }));
  return onClose;
};

describe('ReportRequestDialog', () => {
  beforeEach(() => {
    mocks.report.mockReset();
    mocks.toast.mockReset();
    mocks.peek.mockReset();
  });

  it('reports a plain request without franked text and rejects it by default', async () => {
    mocks.report.mockReturnValue(result(Promise.resolve()));
    render(<ReportRequestDialog request={plain} onClose={vi.fn()} />);
    expect(screen.getByRole('heading', { level: 3, name: 'Report message request from Eve' })).toBeInTheDocument();
    expect(screen.getByText(/also if you reject the request/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Also reject the request' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Spam' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('Report sent and request rejected.'));
    expect(mocks.report).toHaveBeenCalledWith({ requestId: '5', reason: 'spam', note: null, reject: true });
    expect(mocks.peek).not.toHaveBeenCalled();
  });

  it('keeps the request when the reporter unticks reject', async () => {
    mocks.report.mockReturnValue(result(Promise.resolve()));
    open(plain);
    fireEvent.click(screen.getByTestId('action-dialog-option'));
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('Report sent. Thank you.'));
    expect(mocks.report).toHaveBeenCalledWith(expect.objectContaining({ reject: false }));
  });

  it('checks the encrypted message first and sends its text with the franking key', async () => {
    let finish: (text: EnvelopeText) => void = () => undefined;
    mocks.peek.mockReturnValue(new Promise<EnvelopeText>((resolve) => { finish = resolve; }));
    mocks.report.mockReturnValue(result(Promise.resolve()));
    const onClose = open(encrypted);
    expect(mocks.peek).toHaveBeenCalledWith(read);
    expect(screen.getByText('Checking the message…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send report' })).toBeDisabled();
    finish({ kind: 'text', text: 'cheap followers', confirmed: true, frankingKey: KEY, frankingCommitment: 'c' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send report' })).toBeEnabled());
    expect(screen.queryByText(/can't be verified/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.report).toHaveBeenCalledWith({
      requestId: '5', reason: 'spam', note: null, reject: true, franked: { text: 'cheap followers', franking_key: KEY },
    });
  });

  it.each<[string, EnvelopeText]>([
    ['keys are missing', { kind: 'waiting' }],
    ['no franking key is inside', { kind: 'text', text: 'hi', confirmed: true }],
  ])('says it cannot verify the message when %s and reports it without text', async (_, text) => {
    mocks.peek.mockResolvedValue(text);
    mocks.report.mockReturnValue(result(Promise.resolve()));
    open(encrypted);
    expect(await screen.findByText(/can't be verified, so it is reported without its text/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Report without text' }));
    await waitFor(() => expect(mocks.report).toHaveBeenCalledWith({ requestId: '5', reason: 'spam', note: null, reject: true }));
  });

  it('offers the text only when the decrypted message opens the commitment the server stored with the request (L131)', async () => {
    mocks.peek.mockResolvedValue({ kind: 'text', text: 'cheap followers', confirmed: true, frankingKey: KEY, frankingCommitment: 'other' });
    mocks.report.mockReturnValue(result(Promise.resolve()));
    open(encrypted);
    expect(await screen.findByText(/can't be verified, so it is reported without its text/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Report without text' }));
    await waitFor(() => expect(mocks.report).toHaveBeenCalledWith({ requestId: '5', reason: 'spam', note: null, reject: true }));
  });

  it('turns a refused franked text into a report without text instead of a dead end', async () => {
    mocks.peek.mockResolvedValue({ kind: 'text', text: 'cheap followers', confirmed: true, frankingKey: KEY, frankingCommitment: 'c' });
    mocks.report.mockReturnValueOnce(failure(refusal)).mockReturnValueOnce(result(Promise.resolve()));
    const onClose = open(encrypted);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send report' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText(/can't be verified, so it is reported without its text/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Report without text' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.report).toHaveBeenLastCalledWith({ requestId: '5', reason: 'spam', note: null, reject: true });
  });

  it('counts a request answered in the meantime as reported, because the server keeps the report', async () => {
    mocks.report.mockReturnValue(failure({ status: 409, data: { code: 'conflict' } }));
    const onClose = open(plain);
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.toast).toHaveBeenCalledWith('Report sent. Thank you.');
  });

  it.each([
    [404, 'This request is no longer pending.'],
    [429, 'You sent too many reports today. Try again tomorrow.'],
    [500, 'Could not send the report. Try again.'],
  ])('stays open and explains a %s failure', async (status, text) => {
    mocks.report.mockReturnValue(failure({ status, data: {} }));
    const onClose = open(plain);
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(onClose).not.toHaveBeenCalled();
  });
});
