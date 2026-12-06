import { useCallback, useEffect, useMemo } from 'react';
import type { Message } from '@/entities/message';
import { forgetGroupMemberIds, groupMemberIds } from '@/entities/group';
import { createPayloadEncryption, useLatest, type EncryptedMember } from '@/features/chat-core';
import { useGroupKeys } from '@/features/e2ee';
import type { EntityId } from '@/shared/api/entityId';
import type { GroupDetails } from './GroupProfileTypes';

const MEMBERSHIP_LINES = new Set(['member_joined', 'member_left', 'member_removed', 'member_added']);

export const isEncryptedGroup = (group: Pick<GroupDetails, 'encrypted_since' | 'encrypted_until'> | null | undefined) => (
  !!group?.encrypted_since && !group.encrypted_until
);

const lastMembershipLine = (messages: Message[]) => {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const kind = messages[index].system_event?.kind;
    if (kind && MEMBERSHIP_LINES.has(kind)) return String(messages[index].id);
  }
  return null;
};

export const useGroupEncryption = (chatId: EntityId, groupDetails: GroupDetails | null, messages: Message[]) => {
  const id = String(chatId);
  const encrypted = isEncryptedGroup(groupDetails);
  const participantsRef = useLatest(groupDetails?.participants ?? []);
  const role = groupDetails?.current_user_role;
  const mentionAll = role === 'owner' || role === 'admin';
  const membershipLine = lastMembershipLine(messages);
  const participants = groupDetails?.participants;

  useEffect(() => {
    forgetGroupMemberIds(id);
  }, [id, membershipLine, participants]);

  const memberIds = useCallback(() => groupMemberIds(id), [id]);
  const { changedMemberIds, onSendError } = useGroupKeys(encrypted ? id : null, memberIds);

  const members = useCallback(async (): Promise<EncryptedMember[]> => {
    const ids = await groupMemberIds(id);
    const names = new Map(participantsRef.current.map((participant) => [String(participant.id), participant.username]));
    return ids.map((memberId) => ({ id: memberId, username: names.get(memberId) }));
  }, [id, participantsRef]);

  const encryptPayload = useMemo(() => (
    encrypted ? createPayloadEncryption({ chatId: id, members, mentionAll, onError: onSendError }) : undefined
  ), [encrypted, id, members, mentionAll, onSendError]);

  const changedMembers = useMemo(() => {
    const byId = new Map((participants ?? []).map((participant) => [String(participant.id), participant]));
    return changedMemberIds.map((memberId) => {
      const participant = byId.get(memberId);
      return { id: memberId, name: participant?.display_name || participant?.username || memberId };
    });
  }, [changedMemberIds, participants]);

  return { encrypted, encryptPayload, changedMembers };
};
