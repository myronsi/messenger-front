import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApprovalRequest } from '@/entities/chat';
import ApprovalRequestsPage from './ApprovalRequestsPage';

const mocks = vi.hoisted(() => ({ report: vi.fn(), goApi: { value: true } }));

vi.mock('@/entities/message', () => ({ requestContentReport: mocks.report }));
vi.mock('@/shared/api/goSocket', () => ({ isGoApi: () => mocks.goApi.value }));
vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en } = await vi.importActual<typeof import('@/shared/lang/en')>('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations: en }) };
});
vi.mock('@/shared/ui/AuthenticatedImage', () => ({ AuthenticatedImage: () => null }));

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'CIPHER', session_id: 'S', sender_key: 'K', device_id: 'D' };
const requester = { id: '2', username: 'bob', display_name: 'Bob' } as ApprovalRequest['requester'];
const encrypted: ApprovalRequest = {
  id: '9', type: 'direct_message', status: 'pending', requester, chat_id: '77', preview_encrypted: envelope, created_at: '2026-12-06T10:00:00Z',
  preview_franking: { commitment: 'COMMIT' },
};
const plain: ApprovalRequest = { id: '8', type: 'direct_message', status: 'pending', requester, message_text: 'hello', created_at: '2026-12-06T09:00:00Z' };
const invite: ApprovalRequest = { id: '7', type: 'group_invite', status: 'pending', requester, group: { chat_id: '3', name: 'Club' } };

const renderPage = (requests: ApprovalRequest[]) => render(
  <ApprovalRequestsPage inbox={{ requests, unread_count: requests.length }} pendingCount={requests.length} isApproving={false} isRejecting={false}
    onApprove={vi.fn()} onReject={vi.fn()} onBack={vi.fn()} getMediaUrl={() => ''} />,
);

beforeEach(() => {
  mocks.report.mockReset();
  mocks.goApi.value = true;
});

describe('reporting a message request', () => {
  it('offers Report on direct-message requests only', () => {
    renderPage([encrypted, invite]);
    expect(screen.getAllByTestId('report-request')).toHaveLength(1);
  });

  it('hands the encrypted first message over for the franking check, read like the preview for the reserved chat', () => {
    renderPage([encrypted]);
    fireEvent.click(screen.getByRole('button', { name: 'Report' }));
    expect(mocks.report).toHaveBeenCalledWith({
      kind: 'request', requestId: '9', name: 'Bob',
      read: { chatId: '77', senderId: '2', messageId: 'request-9', sentAt: '2026-12-06T10:00:00Z', envelope }, commitment: 'COMMIT',
    });
  });

  it('reports a plain request without anything to decrypt', () => {
    renderPage([plain]);
    fireEvent.click(screen.getByRole('button', { name: 'Report' }));
    expect(mocks.report).toHaveBeenCalledWith({ kind: 'request', requestId: '8', name: 'Bob' });
  });

  it('has no Report on the old API', () => {
    mocks.goApi.value = false;
    renderPage([encrypted]);
    expect(screen.queryByTestId('report-request')).not.toBeInTheDocument();
  });
});
