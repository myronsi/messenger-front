import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2, Pencil, Reply, SendHorizontal, X } from 'lucide-react';
import type { Message } from '@/entities/message';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { EmojiText } from '@/shared/ui/CustomEmoji';

const MAX_LENGTH = 4096;

export type ComposerTarget = { kind: 'reply'; comment: Message } | { kind: 'edit'; comment: Message } | null;

interface Props {
  target: ComposerTarget;
  error: string | null;
  onCancelTarget: () => void;
  onSubmit: (text: string) => Promise<boolean>;
}

const initialText = (target: ComposerTarget) => (target?.kind === 'edit' && typeof target.comment.content === 'string' ? target.comment.content : '');

export const CommentComposer = ({ target, error, onCancelTarget, onSubmit }: Props) => {
  const { translations } = useLanguage();
  const t = translations.channelComments;
  const [text, setText] = useState(() => initialText(target));
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const editing = target?.kind === 'edit';

  useEffect(() => {
    if (target?.kind === 'edit') setText(initialText(target));
    if (target) input.current?.focus({ preventScroll: true });
  }, [target]);

  useEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight, 140)}px`;
  }, [text]);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    const ok = await onSubmit(value);
    setSending(false);
    if (ok) setText('');
  };

  return (
    <form data-testid="comment-composer" onSubmit={(event) => void submit(event)}
      className="shrink-0 border-t border-border bg-background px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2">
      {target && (
        <div className="mb-2 flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-xs text-muted-foreground">
          {editing ? <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Reply className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          <span className="min-w-0 flex-1 truncate">
            {editing ? t.editing : <EmojiText text={t.replyingTo.replace('{name}', target.comment.sender)} />}
          </span>
          <button type="button" onClick={() => { onCancelTarget(); if (editing) setText(''); }}
            aria-label={editing ? t.cancelEdit : t.cancelReply} className="rounded-full p-0.5 hover:bg-accent">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {error && <p role="alert" data-testid="comment-error" className="mb-2 text-xs text-destructive">{error}</p>}
      <div className="flex items-end gap-2">
        <textarea ref={input} value={text} rows={1} maxLength={MAX_LENGTH} placeholder={t.placeholder} aria-label={t.placeholder}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); }
            if (event.key === 'Escape' && target) { event.stopPropagation(); onCancelTarget(); if (editing) setText(''); }
          }}
          className="max-h-[140px] min-h-[40px] flex-1 resize-none rounded-2xl border border-input bg-background px-3 py-2 text-sm text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring" />
        <button type="submit" disabled={!text.trim() || sending} aria-label={editing ? t.save : t.send}
          className="motion-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity disabled:opacity-40">
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizontal className="h-4 w-4" />}
        </button>
      </div>
    </form>
  );
};
