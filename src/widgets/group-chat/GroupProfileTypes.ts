import type { EntityId } from '@/shared/api/entityId';
import type * as React from 'react';

import type { GroupMode, GroupRole } from '@/entities/chat';
import type { ProfileBackground } from '@/entities/user';
import type { SetBackgroundBody } from '@/features/profile';
export type { GroupRole };

export interface GroupParticipant {
  id: EntityId;
  username: string;
  display_name?: string;
  avatar_url: string;
  role: GroupRole;
  is_owner?: boolean;
  is_admin?: boolean;
  is_online?: boolean;
}

export interface GroupPendingInvite {
  request_id: EntityId;
  id: EntityId;
  username: string;
  display_name?: string;
  avatar_url: string;
  status: 'pending';
}

export interface GroupPermissions {
  can_edit_group: boolean;
  can_manage_participants: boolean;
  can_assign_roles: boolean;
  can_delete_any_message: boolean;
  can_delete_group: boolean;
  can_transfer_ownership: boolean;
}

export interface GroupDetails {
  chat_id: EntityId;
  name: string;
  description: string;
  avatar_url: string;
  owner_id: EntityId;
  owner_username: string;
  admin_id?: EntityId;
  admin_username?: string;
  current_user_role?: GroupRole | null;
  permissions: GroupPermissions;
  participants: GroupParticipant[];
  pending_invites?: GroupPendingInvite[];
  background?: ProfileBackground | null;
  public_name?: string | null;
  group_mode: GroupMode;
  member_count: number;
  comments_enabled?: boolean;
  comment_slow_mode?: number;
  notify_comments?: boolean;
  category?: string | null;
  tags?: string[];
  sensitive?: boolean;
  recommendable?: boolean;
  sign_posts?: boolean;
  sensitive_by_staff?: boolean;
  suspended?: boolean;
  public_name_locked?: boolean;
  encrypted_since?: string | null;
  encrypted_until?: string | null;
  my_history_pending?: boolean;
  history_for_link_joins?: boolean;
}

export type GroupProfileConfirmState = {
  title: string;
  message: string;
  consequences?: string[];
  confirmText?: string;
  isDestructive?: boolean;
  isError?: boolean;
  kind?: 'leave' | 'delete' | 'remove';
  onConfirm: () => void;
};


export interface GroupEdits {
  info?: { name: string; description: string };
  avatar?: File | null;
  background?: SetBackgroundBody | null;
}

export interface GroupProfileDialogProps {
  open: boolean;
  isClosing: boolean;
  onOpenChange: (open: boolean) => void;
  chatId: EntityId;
  groupDetails: GroupDetails | null;
  currentGroupName: string;
  currentGroupAvatar: string;
  groupForm: { name: string; description: string };
  setGroupForm: React.Dispatch<React.SetStateAction<{ name: string; description: string }>>;
  participantInput: string;
  setParticipantInput: (value: string) => void;
  isSavingGroup: boolean;
  currentUsername: string;
  groupAvatarInputRef: React.RefObject<HTMLInputElement | null>;
  getAvatarSrc: (avatarUrl?: string | null) => string;
  onAvatarUpload: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onSaveBackground: (body: SetBackgroundBody | null) => Promise<void>;
  onSaveGroup: () => void;
  onSaveGroupEdits: (edits: GroupEdits) => Promise<boolean>;
  onAddParticipant: (usernameOverride?: string) => void;
  onRemoveParticipant: (username: string) => void;
  onRoleChange: (username: string, role: GroupRole) => void;
  onTransferOwner: (username: string) => void;
  onLeaveGroup: () => void;
  onDeleteGroup: () => void;
  onOpenUserProfile: (username: string) => void;
  onJumpToMessage?: (messageId: EntityId) => void;
  groupConfirm: GroupProfileConfirmState | null;
  onCloseGroupConfirm: () => void;
}


export type GroupProfileView = 'details' | 'participants' | 'photos' | 'audios' | 'files' | 'links' | 'voice' | 'emoji';
export type GroupProfileTransition = { from: GroupProfileView; to: GroupProfileView; direction: 'forward' | 'back'; key: number; };
