import React from 'react';
import { AuthenticatedImage } from '@/shared/ui/AuthenticatedImage';
import { EmojiText } from '@/shared/ui/CustomEmoji';
import type { GroupPerson } from './groupPeople';

interface Props {
  person: GroupPerson;
  formerLabel: string;
  getAvatarSrc: (avatarUrl?: string | null) => string;
  onOpenProfile: (username: string) => void;
}

const GroupPersonRow: React.FC<Props> = ({ person, formerLabel, getAvatarSrc, onOpenProfile }) => (
  <button type="button" disabled={!person.username} onClick={() => person.username && onOpenProfile(person.username)}
    className="flex w-full items-center gap-3 rounded-md p-2 text-left hover:bg-accent disabled:hover:bg-transparent">
    <AuthenticatedImage src={getAvatarSrc(person.avatarUrl)} alt={person.former ? formerLabel : person.displayName || ''} className="h-8 w-8 rounded-full object-cover" />
    <div className="min-w-0">
      {person.former
        ? <div className="truncate text-sm text-muted-foreground">{formerLabel}</div>
        : <div className="truncate text-sm font-medium"><EmojiText text={person.displayName || ''} /></div>}
      {person.username && <div className="truncate text-xs text-muted-foreground">@{person.username}</div>}
    </div>
  </button>
);

export default GroupPersonRow;
