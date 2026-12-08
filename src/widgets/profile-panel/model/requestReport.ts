import type { ApprovalRequest } from '@/entities/chat';
import type { ContentReportRequest } from '@/entities/message';

export const requestReportOf = (request: ApprovalRequest, name: string): ContentReportRequest => {
  const envelope = request.preview_encrypted;
  const read = envelope && request.chat_id != null && request.requester ? {
    chatId: String(request.chat_id), senderId: String(request.requester.id), messageId: `request-${request.id}`,
    sentAt: request.created_at ?? undefined, envelope,
  } : undefined;
  const commitment = read ? request.preview_franking?.commitment : undefined;
  return { kind: 'request', requestId: request.id, name, ...(read ? { read } : {}), ...(commitment ? { commitment } : {}) };
};
