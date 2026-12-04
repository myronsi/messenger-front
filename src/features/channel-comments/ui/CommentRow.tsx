import { Ban, MoreHorizontal, Pencil, Reply, Trash2 } from 'lucide-react';
import type { Message } from '@/entities/message';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { resolveMediaUrl } from '@/shared/lib/resolveMediaUrl';
import { formatTime } from '@/shared/utils/dateFormatters';
import { AuthenticatedImage } from '@/shared/ui/AuthenticatedImage';
import { EmojiText } from '@/shared/ui/CustomEmoji';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';

export interface CommentRowActions {
  onReply?: (comment: Message) => void;
  onEdit?: (comment: Message) => void;
  onDelete?: (comment: Message) => void;
  onBan?: (comment: Message) => void;
}

interface Props extends CommentRowActions {
  comment: Message;
  nested: boolean;
  highlighted: boolean;
}

const textOf = (comment: Message) => (typeof comment.content === 'string' ? comment.content : comment.content?.caption ?? comment.content?.file_name ?? '');

export const CommentRow = ({ comment, nested, highlighted, onReply, onEdit, onDelete, onBan }: Props) => {
  const { translations, language } = useLanguage();
  const t = translations.channelComments;
  const quote = nested && comment.reply_to && String(comment.reply_to) !== String(comment.parent_id) ? comment.reply_preview : undefined;
  const hasMenu = !!(onEdit || onDelete || onBan);
  return (
    <div data-testid="comment" data-comment-id={String(comment.id)}
      className={`flex gap-2.5 rounded-lg py-2 pr-2 transition-colors ${nested ? 'pl-12' : 'pl-3'} ${highlighted ? 'bg-primary/10' : ''}`}>
      <AuthenticatedImage src={resolveMediaUrl(comment.avatar_url)} initialsFrom={comment.sender} alt=""
        className={`${nested ? 'h-7 w-7' : 'h-9 w-9'} shrink-0 rounded-full object-cover`} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-sm font-semibold text-foreground"><EmojiText text={comment.sender} /></span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {formatTime(comment.timestamp, language)}{comment.edited_at ? ` · ${t.edited}` : ''}
          </span>
        </div>
        {quote && (
          <p data-testid="comment-quote" className="mt-0.5 truncate border-l-2 border-primary/60 pl-2 text-xs text-muted-foreground">
            <span className="font-medium text-primary"><EmojiText text={quote.sender} /></span>{' '}
            <EmojiText text={textOf(quote)} />
          </p>
        )}
        <p className="whitespace-pre-wrap wrap-break-word text-sm text-foreground"><EmojiText text={textOf(comment)} /></p>
        <div className="mt-0.5 flex items-center gap-1">
          {onReply && (
            <button type="button" onClick={() => onReply(comment)}
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
              <Reply className="h-3.5 w-3.5" aria-hidden="true" />{t.reply}
            </button>
          )}
          {hasMenu && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label={t.more} data-testid="comment-menu"
                  className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="z-70">
                {onEdit && <DropdownMenuItem onSelect={() => onEdit(comment)}><Pencil className="mr-2 h-4 w-4" />{t.edit}</DropdownMenuItem>}
                {onDelete && (
                  <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onDelete(comment)}>
                    <Trash2 className="mr-2 h-4 w-4" />{t.delete}
                  </DropdownMenuItem>
                )}
                {onBan && (
                  <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onBan(comment)}>
                    <Ban className="mr-2 h-4 w-4" />{t.ban}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
    </div>
  );
};
