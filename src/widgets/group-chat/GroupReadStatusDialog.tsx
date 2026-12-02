import React from 'react';
import type { Message } from '@/entities/message';
import { AuthenticatedImage } from '@/shared/ui/AuthenticatedImage';
import { EmojiText } from '@/shared/ui/CustomEmoji';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import type { GroupParticipant } from './GroupProfileTypes';
import type { GroupTranslations } from './groupChatTypes';

interface Props {
  readStatusMessage: Message | null;
  unreadParticipants: GroupParticipant[];
  translations: GroupTranslations;
  getAvatarSrc: (avatarUrl?: string | null) => string;
  handleOpenUserProfile: (username: string) => void;
  onClose: () => void;
}

const GroupReadStatusDialog: React.FC<Props> = ({ readStatusMessage, unreadParticipants, translations, getAvatarSrc, handleOpenUserProfile, onClose }) => (
  <Dialog open={!!readStatusMessage} onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>{translations.readStatus || 'Read status'}</DialogTitle>
      </DialogHeader>
      <div className="max-h-[60vh] overflow-y-auto">
        <div className="mb-4">
          <h3 className="mb-2 text-sm font-medium">{translations.readBy || 'Read by'}</h3>
          {(readStatusMessage?.read_by || []).length > 0 ? (
            <div className="space-y-2">
              {readStatusMessage?.read_by.map((read) => (
                <button key={read.user_id} type="button" onClick={() => read.username && handleOpenUserProfile(read.username)} className="flex w-full items-center gap-3 rounded-md p-2 text-left hover:bg-accent">
                  <AuthenticatedImage src={getAvatarSrc(read.avatar_url)} alt={read.display_name || read.username || ''} className="h-8 w-8 rounded-full object-cover" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium"><EmojiText text={read.display_name || read.username} /></div>
                    {read.username && <div className="truncate text-xs text-muted-foreground">@{read.username}</div>}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{translations.noReadsYet || 'No reads yet'}</p>
          )}
        </div>
        <div>
          <h3 className="mb-2 text-sm font-medium">{translations.notReadYet || 'Not read yet'}</h3>
          {unreadParticipants.length > 0 ? (
            <div className="space-y-2">
              {unreadParticipants.map((participant) => (
                <button key={participant.id} type="button" onClick={() => handleOpenUserProfile(participant.username)} className="flex w-full items-center gap-3 rounded-md p-2 text-left hover:bg-accent">
                  <AuthenticatedImage src={getAvatarSrc(participant.avatar_url)} alt={participant.username} className="h-8 w-8 rounded-full object-cover" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium"><EmojiText text={participant.display_name || participant.username} /></div>
                    <div className="truncate text-xs text-muted-foreground">@{participant.username}</div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{translations.everyoneRead || 'Everyone has read this message'}</p>
          )}
        </div>
      </div>
    </DialogContent>
  </Dialog>
);

export default GroupReadStatusDialog;
