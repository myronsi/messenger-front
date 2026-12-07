import { apiClient } from '@/shared/api/client';
import { uploadCiphertext } from '@/shared/api/encryptedUpload';
import type { components } from '@/shared/api/generated/schema';
import { collectPages, contractData, ContractProblem } from '@/shared/api/tasks';
import { authFetch } from '@/shared/auth/session';
import { resolveMediaUrl } from '@/shared/lib/resolveMediaUrl';
import type { GroupFacts, HistorySharingApi, JoinLine } from './historySharing';

type Group = components['schemas']['Group'];
type SystemEvent = components['schemas']['SystemEvent'];

export interface JoinMessage {
  id: string;
  chat_id: string;
  created_at: string;
  system_event?: Pick<SystemEvent, 'kind' | 'actor_id' | 'target_id' | 'invited_by' | 'joined_by_link'> | null;
}

const CHAT_PAGE = 100;
const JOIN_PAGE = 100;
const JOIN_MAX_PAGES = 20;

export const groupFacts = (group: Group): GroupFacts => {
  const managers = group.members.filter((member) => member.role === 'owner' || member.role === 'admin').map((member) => member.user.id);
  return {
    encrypted: !!group.encrypted,
    historyForLinkJoins: !!group.history_for_link_joins,
    memberIds: group.members.map((member) => member.user.id),
    managerIds: [...new Set([group.owner_id, ...managers])],
    myHistoryPending: !!group.my_history_pending,
  };
};

export const joinLineOf = (message: JoinMessage): JoinLine | null => {
  const event = message.system_event;
  if (!event?.invited_by || (event.kind !== 'member_added' && event.kind !== 'member_joined')) return null;
  const memberId = event.kind === 'member_added' ? event.target_id : event.actor_id;
  if (!memberId) return null;
  return {
    chatId: message.chat_id, messageId: message.id, kind: event.kind, byLink: event.kind === 'member_joined' && event.joined_by_link === true,
    memberId, invitedBy: event.invited_by, at: Date.parse(message.created_at),
  };
};

const messagesBefore = async (chatId: string, before: string | null) => contractData(await apiClient.GET('/chats/{chat_id}/messages', {
  params: { path: { chat_id: chatId }, query: { limit: JOIN_PAGE, ...(before ? { before } : {}) } },
}));

const missing = (error: unknown) => error instanceof ContractProblem && (error.status === 403 || error.status === 404);

export const historySharingApi: HistorySharingApi = {
  async encryptedGroups() {
    const chats = await collectPages(async (after) => contractData(await apiClient.GET('/chats', {
      params: { query: { folder: 'all', limit: CHAT_PAGE, ...(after ? { after } : {}) } },
    })));
    return chats.filter((chat) => chat.type === 'group' && !!chat.encrypted_since && !chat.encrypted_until).map((chat) => chat.id);
  },
  async joinLines(chatId, since) {
    const lines: JoinLine[] = [];
    let before: string | null = null;
    for (let read = 0; read < JOIN_MAX_PAGES; read += 1) {
      const page = await messagesBefore(chatId, before);
      lines.unshift(...page.items.map(joinLineOf).filter((line): line is JoinLine => line !== null));
      const oldest = page.items[0];
      if (!page.next_cursor || !oldest || Date.parse(oldest.created_at) < since) break;
      before = page.next_cursor;
    }
    return lines;
  },
  async group(chatId) {
    try {
      return groupFacts(contractData(await apiClient.GET('/groups/{chat_id}', { params: { path: { chat_id: chatId } } })));
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  },
  async historyRequests(chatId) {
    try {
      return contractData(await apiClient.GET('/groups/{chat_id}/history-requests', { params: { path: { chat_id: chatId } } })).user_ids;
    } catch (error) {
      if (missing(error)) return [];
      throw error;
    }
  },
  async requestDone(chatId, userId) {
    try {
      contractData(await apiClient.POST('/groups/{chat_id}/history-requests/{user_id}/done', {
        params: { path: { chat_id: chatId, user_id: userId } },
      }));
    } catch (error) {
      if (!(error instanceof ContractProblem && error.status === 409)) throw error;
    }
  },
  async upload(data, { chatId, recipientId, onProgress }) {
    const attachment = await uploadCiphertext(new Blob([data as Uint8Array<ArrayBuffer>]), { kind: 'file', bundle: { chatId, recipientId }, onProgress });
    return attachment.url;
  },
  async download(url) {
    const response = await authFetch(resolveMediaUrl(url, ''), { cache: 'no-store' });
    if (!response.ok) throw new ContractProblem(response.status, null);
    return new Uint8Array(await response.arrayBuffer());
  },
};
