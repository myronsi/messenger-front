import type { EntityId } from '@/shared/api/entityId';
import type { components } from '@/shared/api/generated/schema';

export type MessagePoll = components['schemas']['Poll'];
export type SealedPoll = components['schemas']['SealedPoll'];
export type PollCreate = components['schemas']['PollCreate'];
export type LocationCreate = components['schemas']['LocationCreate'];

export interface ContactUser {
  id: EntityId;
  username: string;
  display_name: string;
  avatar_url?: string;
  is_deleted?: boolean;
}

export interface MessageContact {
  user_id: EntityId;
  user: ContactUser | null;
}

export interface MessageLocation {
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  title: string | null;
  map: { url: string; width: number; height: number } | null;
}

export type RichSend =
  | { type: 'poll'; poll: PollCreate }
  | { type: 'contact'; contact: { user_id: string }; user?: ContactUser }
  | { type: 'location'; location: LocationCreate };

export interface RichFields {
  poll?: MessagePoll;
  sealed_poll?: SealedPoll;
  contact?: MessageContact;
  location?: MessageLocation;
  outgoing?: RichSend;
}

export interface GroupChangeFields {
  old_name?: string;
  new_name?: string;
  avatar_removed?: boolean;
}

export interface CommentFields {
  thread_root_id?: EntityId | null;
  parent_id?: EntityId | null;
  comment_count?: number | null;
  comments_enabled?: boolean | null;
}
