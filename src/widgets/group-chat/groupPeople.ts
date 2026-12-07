import type { UserMessageMeta } from '@/entities/message';
import type { GroupParticipant } from './GroupProfileTypes';

export interface GroupPerson {
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  former: boolean;
}

export type GroupMembersById = ReadonlyMap<string, GroupParticipant>;

export const membersById = (participants: readonly GroupParticipant[]): GroupMembersById => (
  new Map(participants.map((participant) => [String(participant.id), participant]))
);

export const groupPerson = (meta: UserMessageMeta, members: GroupMembersById): GroupPerson => {
  const participant = members.get(String(meta.user_id));
  const username = participant?.username || meta.username || null;
  return {
    username,
    displayName: participant?.display_name || meta.display_name || username,
    avatarUrl: participant?.avatar_url || meta.avatar_url || null,
    former: !participant && !username && members.size > 0,
  };
};
