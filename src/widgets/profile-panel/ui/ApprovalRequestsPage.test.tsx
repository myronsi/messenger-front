import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApprovalRequest } from '@/entities/chat';
import ApprovalRequestsPage from './ApprovalRequestsPage';

const mocks = vi.hoisted(() => ({ peek: vi.fn(), version: { value: 0 } }));

vi.mock('@/shared/lib/encryptedText', async (original) => ({
  ...(await original<object>()), peekEnvelope: mocks.peek, useEncryptedTextVersion: () => mocks.version.value,
}));
vi.mock('@/shared/contexts/LanguageContext', () => ({
  useLanguage: () => ({
    translations: {
      encryptedMessage: 'Encrypted message', encryptedUnconfirmed: "The sender can't be confirmed on this device", encryptedUnconfirmedHint: 'Key from the backup', appShell: { messageRequests: 'Requests' },
      reject: 'Reject', approve: 'Approve', moderation: { report: 'Report' },
    },
  }),
}));
vi.mock('@/shared/ui/AuthenticatedImage', () => ({ AuthenticatedImage: () => null }));
vi.mock('../model/settingsLayout', () => ({ useSettingsLayout: () => 'page' }));

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'CIPHER', session_id: 'S', sender_key: 'K', device_id: 'D' };
const requester = { id: '2', username: 'bob', display_name: 'Bob' } as ApprovalRequest['requester'];
const encryptedRequest: ApprovalRequest = {
  id: '9', type: 'direct_message', status: 'pending', requester, chat_id: '77', preview_encrypted: envelope, created_at: '2026-12-06T10:00:00Z',
};

const renderPage = (requests: ApprovalRequest[], onApprove = vi.fn()) => render(
  <ApprovalRequestsPage inbox={{ requests, unread_count: requests.length }} pendingCount={requests.length} isApproving={false} isRejecting={false}
    onApprove={onApprove} onReject={vi.fn()} onBack={vi.fn()} getMediaUrl={() => ''} />,
);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.version.value = 0;
});

describe('message requests', () => {
  it('shows the text of an encrypted request, decrypted for the reserved chat without touching the message cache', async () => {
    mocks.peek.mockResolvedValue({ kind: 'text', text: 'hi from bob', confirmed: true });
    renderPage([encryptedRequest]);
    expect(await screen.findByText('hi from bob')).toBeInTheDocument();
    expect(mocks.peek).toHaveBeenCalledWith({
      chatId: '77', senderId: '2', messageId: 'request-9', sentAt: '2026-12-06T10:00:00Z', envelope,
    });
    expect(screen.queryByTestId('encrypted-unconfirmed')).not.toBeInTheDocument();
  });

  it('says the sender cannot be confirmed when the request text comes from an unconfirmed device', async () => {
    mocks.peek.mockResolvedValue({ kind: 'text', text: 'hi from bob', confirmed: false });
    renderPage([encryptedRequest]);
    expect(await screen.findByText('hi from bob')).toBeInTheDocument();
    expect(screen.getByTestId('encrypted-unconfirmed')).toHaveAccessibleName("The sender can't be confirmed on this device");
    expect(screen.queryByText('Key from the backup')).not.toBeInTheDocument();
  });

  it('shows "Encrypted message" while the key is missing, keeps the request answerable, and reads it once the key arrives', async () => {
    mocks.peek.mockResolvedValueOnce({ kind: 'waiting' }).mockResolvedValue({ kind: 'text', text: 'hi from bob', confirmed: true });
    const onApprove = vi.fn();
    const { rerender } = renderPage([encryptedRequest], onApprove);
    expect(await screen.findByText('Encrypted message')).toBeInTheDocument();
    act(() => screen.getByRole('button', { name: 'Approve' }).click());
    expect(onApprove).toHaveBeenCalledWith(encryptedRequest);

    mocks.version.value = 1;
    rerender(
      <ApprovalRequestsPage inbox={{ requests: [encryptedRequest], unread_count: 1 }} pendingCount={1} isApproving={false} isRejecting={false}
        onApprove={onApprove} onReject={vi.fn()} onBack={vi.fn()} getMediaUrl={() => ''} />,
    );
    expect(await screen.findByText('hi from bob')).toBeInTheDocument();
  });

  it('shows a plain request text as before', () => {
    renderPage([{ id: '8', type: 'direct_message', status: 'pending', requester, message_text: 'plain hello' }]);
    expect(screen.getByTestId('request-preview')).toHaveTextContent('plain hello');
    expect(mocks.peek).not.toHaveBeenCalled();
  });
});
