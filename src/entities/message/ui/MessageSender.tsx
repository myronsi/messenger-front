import { AuthenticatedImage } from '@/shared/ui/AuthenticatedImage';
import { EmojiText } from '@/shared/ui/CustomEmoji';
import { resolveMediaUrl } from '@/shared/lib/resolveMediaUrl';
import type { Message } from '../model/types';

interface Props {
  message: Message;
  onOpen: (username: string) => void;
}

const open = (message: Message, onOpen: Props['onOpen']) => (event: React.MouseEvent) => {
  event.stopPropagation();
  if (!message.posted_as_channel) onOpen(message.sender_username || message.sender);
};

export const SenderAvatar = ({ message, onOpen }: Props) => (
  <button type="button" disabled={message.posted_as_channel} data-testid="message-sender-avatar" onClick={open(message, onOpen)}
    className="mb-1 shrink-0 rounded-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
    <AuthenticatedImage src={resolveMediaUrl(message.avatar_url)} alt={message.sender}
      className="motion-avatar h-8 w-8 rounded-full object-cover transition-opacity hover:opacity-80" />
  </button>
);

export const SenderName = ({ message, onOpen }: Props) => (
  <button type="button" disabled={message.posted_as_channel} data-testid="message-sender-name" onClick={open(message, onOpen)}
    className="motion-press mb-1 max-w-[220px] truncate rounded px-1 text-sm text-muted-foreground hover:text-foreground disabled:hover:text-muted-foreground">
    <EmojiText text={message.sender} />
  </button>
);

export const PostSignature = ({ signature, isMine }: { signature: string; isMine: boolean }) => (
  <p data-testid="post-signature" className={`mt-1 truncate text-xs italic ${isMine ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
    <EmojiText text={signature} />
  </p>
);
