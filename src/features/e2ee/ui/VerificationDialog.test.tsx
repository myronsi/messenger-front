import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerificationView } from '../model/verification';
import { VerificationDialog } from './VerificationDialog';

const openSetup = vi.fn();
const flow = {
  accept: vi.fn(), confirm: vi.fn(), cancel: vi.fn(), useEmoji: vi.fn(), showQrCode: vi.fn(), scanQrCode: vi.fn(), answerQrScanned: vi.fn(),
};
let views: VerificationView[] = [];
const listeners = new Set<() => void>();
const setViews = (next: VerificationView[]) => {
  views = next;
  listeners.forEach((listener) => listener());
};

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations, setLanguage: () => {} }) };
});
const device = vi.hoisted(() => ({ phone: true, camera: true }));
vi.mock('./useQrDevice', () => ({ useQrDevice: () => device }));
vi.mock('@/shared/lib/useOpenEncryptionSetup', () => ({ useOpenEncryptionSetup: () => openSetup }));
vi.mock('./QrCodeScanner', () => ({
  QrCodeScanner: ({ onCode, onProblem }: { onCode: (bytes: Uint8ClampedArray) => Promise<boolean>; onProblem: (problem: string) => void }) => <>
    <button onClick={() => void onCode(new Uint8ClampedArray([7, 7]))}>Fake scan</button>
    <button onClick={() => onProblem('denied')}>Fake deny</button>
  </>,
}));
const protection = vi.hoisted(() => ({ value: null as string | null }));
vi.mock('../model/useProtection', () => ({ useProtection: (wanted: boolean) => (wanted ? protection.value : null) }));
vi.mock('@/entities/user', () => ({ useGetUserByIdQuery: () => ({ data: { display_name: 'Ben', username: 'ben' } }) }));
vi.mock('../model/useVerifications', async (importOriginal) => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  return {
    ...await importOriginal<typeof import('../model/useVerifications')>(),
    useVerifications: () => ({ flow, views: useSyncExternalStore(subscribe, () => views) }),
  };
});

const EMOJI = ['🐶', '🐱', '🦁', '🐎', '🦄', '🐷', '🐘'].map((symbol, index) => ({ symbol, description: `Animal ${index}` }));

const view = (patch: Partial<VerificationView>): VerificationView => ({
  id: '@u:messenger|flow', userId: '@u:messenger', deviceId: 'c3a6e4d8-2a9d', own: true, weStarted: false, stage: 'requested', emoji: null, qrCode: null, canShowQr: true, canScanQr: true, cancelCode: null, cancelledByUs: false, ...patch,
});

describe('VerificationDialog', () => {
  beforeEach(() => {
    views = [];
    Object.assign(device, { phone: true, camera: true });
    protection.value = null;
    openSetup.mockReset();
    Object.values(flow).forEach((mock) => mock.mockReset().mockResolvedValue(undefined));
  });

  it('asks whether a new sign-in is the user, approves it, compares emoji and confirms', async () => {
    setViews([view({})]);
    render(<VerificationDialog />);
    expect(screen.getByRole('heading', { level: 3, name: 'Is this you signing in?' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('A new sign-in to your account (c3a6e4d8) asks for your history. Approve only if it is you.');
    expect(screen.getByRole('button', { name: 'Not me' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(flow.accept).toHaveBeenCalledWith('@u:messenger|flow'));

    act(() => setViews([view({ stage: 'emoji', emoji: EMOJI })]));
    expect(screen.getByTestId('verification-emoji').querySelectorAll('li')).toHaveLength(7);
    fireEvent.click(screen.getByRole('button', { name: 'They match' }));
    await waitFor(() => expect(flow.confirm).toHaveBeenCalledWith('@u:messenger|flow'));

    act(() => setViews([view({ stage: 'done' })]));
    expect(screen.getByRole('status')).toHaveTextContent('Your other device is verified and gets your keys.');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('verification-dialog')).not.toBeInTheDocument();
  });

  it('says this device is verified at once and shows the key transfer finishing below it', () => {
    setViews([view({ weStarted: true, stage: 'confirmed' })]);
    protection.value = 'finishing';
    const { rerender } = render(<VerificationDialog />);
    act(() => setViews([view({ weStarted: true, stage: 'done' })]));

    expect(screen.getAllByRole('status')[0]).toHaveTextContent('This device is verified.');
    expect(screen.getByTestId('verification-finishing')).toHaveTextContent('Finishing setup… Keep your other device open for a moment.');

    protection.value = 'on';
    rerender(<VerificationDialog />);
    expect(screen.queryByTestId('verification-finishing')).not.toBeInTheDocument();
    expect(screen.getByTestId('verification-finished')).toHaveTextContent('Setup finished. Your history unlocks here.');
  });

  it('declines a sign-in that is not the user', async () => {
    setViews([view({})]);
    render(<VerificationDialog />);
    fireEvent.click(screen.getByRole('button', { name: 'Not me' }));
    await waitFor(() => expect(flow.cancel).toHaveBeenCalledWith('@u:messenger|flow'));
    expect(screen.queryByTestId('verification-dialog')).not.toBeInTheDocument();
    expect(flow.accept).not.toHaveBeenCalled();
  });

  it('lets the new device try another way: it cancels the request and opens the recovery key and passkey options', async () => {
    setViews([view({ weStarted: true })]);
    render(<VerificationDialog />);
    expect(screen.getByRole('status')).toHaveTextContent('On your other device, tap Approve. Then compare what both screens show.');
    fireEvent.click(screen.getByRole('button', { name: 'Try another way' }));
    await waitFor(() => expect(flow.cancel).toHaveBeenCalledWith('@u:messenger|flow'));
    expect(openSetup).toHaveBeenCalled();
    expect(screen.queryByTestId('verification-dialog')).not.toBeInTheDocument();
  });

  it('offers no other way to a contact verification or during the comparison', () => {
    setViews([view({ userId: '@ben:messenger', own: false, weStarted: true, id: '@ben:messenger|a' })]);
    const { unmount } = render(<VerificationDialog />);
    expect(screen.queryByRole('button', { name: 'Try another way' })).not.toBeInTheDocument();
    unmount();
    setViews([view({ weStarted: true, stage: 'emoji', emoji: EMOJI })]);
    render(<VerificationDialog />);
    expect(screen.queryByRole('button', { name: 'Try another way' })).not.toBeInTheDocument();
  });

  it('cancels when the emoji differ and says so', async () => {
    setViews([view({ stage: 'emoji', emoji: EMOJI })]);
    render(<VerificationDialog />);
    fireEvent.click(screen.getByRole('button', { name: "They don't match" }));
    await waitFor(() => expect(flow.cancel).toHaveBeenCalledWith('@u:messenger|flow'));
    act(() => setViews([view({ stage: 'cancelled', cancelCode: 'm.mismatched_sas' })]));
    expect(screen.getByRole('status')).toHaveTextContent("The emoji didn't match, so nothing was verified.");
  });

  it('names a contact who asks by display name and @username, so a chosen name cannot pass as an own device', () => {
    setViews([view({ userId: '@ben:messenger', own: false, id: '@ben:messenger|in' })]);
    render(<VerificationDialog />);
    expect(screen.getByRole('status')).toHaveTextContent('Ben (@ben) wants to verify you.');
  });

  it('does not open for requests that ended before it saw them', () => {
    setViews([view({ stage: 'done' }), view({ id: '@u:messenger|old', stage: 'cancelled' })]);
    render(<VerificationDialog />);
    expect(screen.queryByTestId('verification-dialog')).not.toBeInTheDocument();
  });

  it('cancels the requests to all devices of a contact together', async () => {
    const ben = { userId: '@ben:messenger', own: false, weStarted: true };
    setViews([view({ ...ben, id: '@ben:messenger|a' }), view({ ...ben, id: '@ben:messenger|b' })]);
    render(<VerificationDialog />);
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for Ben (@ben) to accept');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(flow.cancel.mock.calls.map(([id]) => id).sort()).toEqual(['@ben:messenger|a', '@ben:messenger|b']));
  });

  it('shows the code first on a trusted desktop without a camera and offers emoji instead', async () => {
    Object.assign(device, { phone: false, camera: false });
    setViews([view({ stage: 'qr-show', qrCode: '1'.repeat(25) })]);
    render(<VerificationDialog />);
    expect(screen.getByRole('img', { name: 'Verification code. Scan it with your new device' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Scan this code with your new device.');
    expect(screen.queryByRole('button', { name: 'Scan a code instead' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use emoji instead' }));
    await waitFor(() => expect(flow.useEmoji).toHaveBeenCalledWith('@u:messenger|flow'));
  });

  it('opens the scanner first on a trusted phone and switches to its code', async () => {
    setViews([view({ stage: 'qr-show', qrCode: '1'.repeat(25) })]);
    render(<VerificationDialog />);
    expect(screen.getByRole('button', { name: 'Fake scan' })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Verification code. Scan it with your new device' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show a code instead' }));
    expect(await screen.findByRole('img', { name: 'Verification code. Scan it with your new device' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Scan a code instead' }));
    expect(screen.getByRole('button', { name: 'Fake scan' })).toBeInTheDocument();
  });

  it('shows the code first on a new desktop without a click, and scans instead with its camera', async () => {
    Object.assign(device, { phone: false, camera: true });
    setViews([view({ weStarted: true, stage: 'ready' })]);
    render(<VerificationDialog />);
    await waitFor(() => expect(flow.showQrCode).toHaveBeenCalledWith('@u:messenger|flow'));
    expect(screen.queryByRole('button', { name: 'Fake scan' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Starting the comparison…');

    act(() => setViews([view({ weStarted: true, stage: 'qr-show', qrCode: '1'.repeat(25) })]));
    expect(screen.getByRole('img', { name: 'Verification code. Scan it with your other device' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Scan this code with your other device. If it shows a code too, choose “Scan a code instead” there.');
    fireEvent.click(screen.getByRole('button', { name: 'Scan a code instead' }));
    expect(screen.getByRole('button', { name: 'Fake scan' })).toBeInTheDocument();
    expect(flow.showQrCode).toHaveBeenCalledTimes(1);
  });

  it('scans on the new device, refuses a foreign code and shows the check mark after a good one', async () => {
    flow.scanQrCode.mockRejectedValueOnce(new Error('flow mismatch'));
    setViews([view({ weStarted: true, stage: 'ready' })]);
    render(<VerificationDialog />);
    fireEvent.click(screen.getByRole('button', { name: 'Fake scan' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This code is not from your other device.');

    fireEvent.click(screen.getByRole('button', { name: 'Fake scan' }));
    await waitFor(() => expect(flow.scanQrCode).toHaveBeenCalledTimes(2));
    expect(flow.scanQrCode).toHaveBeenLastCalledWith('@u:messenger|flow', new Uint8Array([7, 7]));
    act(() => setViews([view({ weStarted: true, stage: 'qr-scanned' })]));
    expect(screen.getByTestId('verification-check')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Now confirm on your other device.');
  });

  it('asks about the check mark and answers yes or no', async () => {
    setViews([view({ stage: 'qr-confirm' })]);
    render(<VerificationDialog />);
    expect(screen.getByRole('status')).toHaveTextContent('Did the other device show a check mark?');
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    await waitFor(() => expect(flow.answerQrScanned).toHaveBeenCalledWith('@u:messenger|flow', false));
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(flow.answerQrScanned).toHaveBeenLastCalledWith('@u:messenger|flow', true));

    act(() => setViews([view({ stage: 'cancelled', cancelCode: 'm.key_mismatch', cancelledByUs: true })]));
    expect(screen.getByRole('status')).toHaveTextContent('Verification stopped. Nothing was shared.');
  });

  it('offers to show a code when the camera is denied, and says when the other device cancelled', async () => {
    setViews([view({ weStarted: true, stage: 'ready' })]);
    render(<VerificationDialog />);
    fireEvent.click(screen.getByRole('button', { name: 'Fake deny' }));
    expect(screen.getByRole('status')).toHaveTextContent('Camera access was denied.');
    fireEvent.click(screen.getByRole('button', { name: 'Show a code instead' }));
    await waitFor(() => expect(flow.showQrCode).toHaveBeenCalledWith('@u:messenger|flow'));
    expect(screen.getByRole('button', { name: 'Use emoji instead' })).toBeInTheDocument();

    act(() => setViews([view({ weStarted: true, stage: 'cancelled', cancelCode: 'm.user' })]));
    expect(screen.getByRole('status')).toHaveTextContent('Cancelled on the other device.');
  });
});
