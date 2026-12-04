import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, MessageCircleOff, X } from 'lucide-react';
import type { Message } from '@/entities/message';
import { countLabel } from '@/entities/chat';
import type { EntityId } from '@/shared/api/entityId';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { localeOf } from '@/shared/lang/languages';
import { EmojiText } from '@/shared/ui/CustomEmoji';
import ConfirmModal from '@/shared/ui/ConfirmModal';
import { toast } from '@/shared/ui/sonner';
import { useBanCommenterMutation } from '../api/commentsApi';
import { commentErrorOf, slowModeLabel } from '../model/commentErrors';
import { replyCount, type CommentLane } from '../model/threadState';
import { useCommentThread } from '../model/useCommentThread';
import { CommentComposer, type ComposerTarget } from './CommentComposer';
import { CommentRow } from './CommentRow';

export type CommentRole = 'owner' | 'admin' | 'moderator' | 'member' | null | undefined;

export interface CommentThreadPanelProps {
  chatId: EntityId;
  postId: EntityId;
  post?: Message;
  focusId?: string | null;
  focusParentId?: string | null;
  currentUserId: EntityId;
  role: CommentRole;
  channelCommentsEnabled: boolean;
  slowMode: number;
  onClose: () => void;
  onCountChange?: (postId: EntityId, delta: number) => void;
}

const HIGHLIGHT_MS = 2500;
const linkButton = 'flex items-center gap-1 rounded px-1.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary/10 disabled:opacity-50';

const postText = (post?: Message) => {
  if (!post) return '';
  if (typeof post.content === 'string') return post.content;
  return post.content?.caption || post.content?.file_name || '';
};

export const CommentThreadPanel = ({
  chatId, postId, post, focusId = null, focusParentId = null, currentUserId, role, channelCommentsEnabled, slowMode, onClose, onCountChange,
}: CommentThreadPanelProps) => {
  const { translations, language } = useLanguage();
  const t = translations.channelComments;
  const thread = useCommentThread({ chatId, postId, focusId, focusParentId });
  const { state } = thread;
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(focusParentId ? [focusParentId] : []));
  const [target, setTarget] = useState<ComposerTarget>(null);
  const [error, setError] = useState<string | null>(null);
  const [closedHere, setClosedHere] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Message | null>(null);
  const [highlight, setHighlight] = useState<string | null>(focusId);
  const list = useRef<HTMLDivElement>(null);
  const [ban] = useBanCommenterMutation();

  const moderator = role === 'owner' || role === 'admin' || role === 'moderator';
  const open = channelCommentsEnabled && post?.comments_enabled !== false && !closedHere;
  const total = post?.comment_count ?? 0;
  const isMine = (comment: Message) => comment.sender_id != null && String(comment.sender_id) === String(currentUserId);

  useEffect(() => {
    setExpanded(new Set(focusParentId ? [focusParentId] : []));
    setHighlight(focusId);
    setTarget(null);
    setError(null);
    setClosedHere(false);
  }, [focusId, focusParentId, postId]);

  const focusReady = !!focusId && state.top.loaded && (!focusParentId || !!state.replies[focusParentId]?.loaded);
  useEffect(() => {
    if (!focusReady || !focusId) return;
    list.current?.querySelector(`[data-comment-id="${focusId}"]`)?.scrollIntoView({ block: 'center' });
    const timer = window.setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [focusId, focusReady]);

  const toggleReplies = (comment: Message) => {
    const id = String(comment.id);
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    if (!expanded.has(id) && !state.replies[id]?.loaded) thread.loadReplies(id);
  };

  const submit = async (text: string) => {
    setError(null);
    const current = target;
    try {
      if (current?.kind === 'edit') {
        await thread.edit(current.comment.id, text);
        setTarget(null);
        return true;
      }
      const comment = await thread.send(text, current?.comment ?? null);
      setTarget(null);
      onCountChange?.(postId, 1);
      if (comment.parent_id != null) {
        const parent = String(comment.parent_id);
        setExpanded((previous) => new Set(previous).add(parent));
        if (!state.replies[parent]?.loaded) thread.loadReplies(parent);
      } else {
        window.requestAnimationFrame(() => list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' }));
      }
      return true;
    } catch (failure) {
      const kind = current?.kind === 'edit' ? 'failed' : commentErrorOf(failure, open);
      if (kind === 'off') setClosedHere(true);
      setError(kind === 'slow'
        ? slowMode > 0 ? t.errors.slow.replace('{interval}', slowModeLabel(slowMode, t.units)) : t.errors.failed
        : t.errors[kind]);
      return false;
    }
  };

  const confirmDelete = async () => {
    const comment = pendingDelete;
    setPendingDelete(null);
    if (!comment) return;
    try {
      await thread.remove(comment.id);
      onCountChange?.(postId, -1);
    } catch {
      toast(t.actionFailed);
    }
  };

  const banAuthor = async (comment: Message) => {
    if (comment.sender_id == null) return;
    try {
      await ban({ chatId, userId: comment.sender_id }).unwrap();
      toast(t.banDone.replace('{name}', comment.sender));
    } catch {
      toast(t.actionFailed);
    }
  };

  const actionsFor = (comment: Message) => {
    const mine = isMine(comment);
    return {
      onReply: open ? (item: Message) => { setError(null); setTarget({ kind: 'reply', comment: item }); } : undefined,
      onEdit: mine && typeof comment.content === 'string' ? (item: Message) => { setError(null); setTarget({ kind: 'edit', comment: item }); } : undefined,
      onDelete: mine || moderator ? setPendingDelete : undefined,
      onBan: moderator && !mine && comment.sender_id != null ? (item: Message) => void banAuthor(item) : undefined,
    };
  };

  const renderReplies = (comment: Message) => {
    const id = String(comment.id);
    const lane: CommentLane | undefined = state.replies[id];
    const count = replyCount(comment);
    const shown = expanded.has(id);
    if (!count && !lane?.items.length) return null;
    return (
      <div data-testid="comment-replies">
        {shown && lane?.items.map((reply) => (
          <CommentRow key={String(reply.id)} comment={reply} nested highlighted={highlight === String(reply.id)} {...actionsFor(reply)} />
        ))}
        <div className="flex items-center gap-2 pl-12">
          {shown && lane?.next && (
            <button type="button" className={linkButton} disabled={lane.loading} onClick={() => thread.loadReplies(id)}>
              <ChevronDown className="h-3.5 w-3.5" />{t.showMore}
            </button>
          )}
          <button type="button" data-testid="toggle-replies" className={linkButton} onClick={() => toggleReplies(comment)}>
            {shown ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            {shown ? t.hideReplies : countLabel(t.showReplies, count, localeOf(language))}
          </button>
          {lane?.loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-label={translations.loading} />}
        </div>
      </div>
    );
  };

  return (
    <aside data-testid="comment-thread" aria-label={t.title}
      onKeyDown={(event) => { if (event.key === 'Escape' && !event.defaultPrevented) { event.stopPropagation(); onClose(); } }}
      className="absolute inset-0 z-55 flex min-h-0 flex-col bg-background md:relative md:inset-auto md:z-auto md:w-[360px] md:shrink-0 md:border-l md:border-border lg:w-[400px]">
      <header className="flex h-[72px] shrink-0 items-center gap-2 border-b border-border px-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-foreground">{t.title}</h2>
          {total > 0 && <p className="truncate text-xs text-muted-foreground">{countLabel(t.count, total, localeOf(language))}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label={t.close} data-testid="close-comment-thread"
          className="motion-press shrink-0 rounded-full p-2 transition-colors hover:bg-accent">
          <X className="h-5 w-5" />
        </button>
      </header>
      <div ref={list} data-testid="comment-list" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-3">
        {post && postText(post) && (
          <div data-testid="comment-thread-post" className="mx-2 mb-3 rounded-xl border border-border bg-card px-3 py-2">
            <p className="line-clamp-4 whitespace-pre-wrap wrap-break-word text-sm text-foreground"><EmojiText text={postText(post)} /></p>
          </div>
        )}
        {state.top.earlier && (
          <button type="button" className={`${linkButton} mx-2 mb-1`} disabled={state.top.loading} onClick={thread.loadEarlier}>
            <ChevronUp className="h-3.5 w-3.5" />{t.showEarlier}
          </button>
        )}
        {state.top.items.map((comment) => (
          <div key={String(comment.id)}>
            <CommentRow comment={comment} nested={false} highlighted={highlight === String(comment.id)} {...actionsFor(comment)} />
            {renderReplies(comment)}
          </div>
        ))}
        {state.top.loading && (
          <div role="status" className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label={translations.loading} /></div>
        )}
        {state.top.failed && (
          <div role="alert" className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
            {t.loadFailed}
            <button type="button" className={linkButton} onClick={() => void thread.loadFirst()}>{t.retry}</button>
          </div>
        )}
        {state.top.loaded && !state.top.loading && !state.top.items.length && !state.top.failed && (
          <p data-testid="comments-empty" className="py-8 text-center text-sm text-muted-foreground">{t.empty}</p>
        )}
        {state.top.next && !state.top.loading && (
          <button type="button" className={`${linkButton} mx-2 mt-1`} onClick={thread.loadMore}>
            <ChevronDown className="h-3.5 w-3.5" />{t.showMore}
          </button>
        )}
      </div>
      {open ? (
        <CommentComposer target={target} error={error} onCancelTarget={() => { setTarget(null); setError(null); }} onSubmit={submit} />
      ) : (
        <p data-testid="comments-closed" className="flex shrink-0 items-center justify-center gap-2 border-t border-border px-4 py-4 text-sm text-muted-foreground">
          <MessageCircleOff className="h-4 w-4" aria-hidden="true" />{channelCommentsEnabled ? t.closed : t.errors.off}
        </p>
      )}
      {pendingDelete && (
        <ConfirmModal title={t.delete} message={t.deleteConfirm} confirmText={t.delete} isDestructive
          onConfirm={() => void confirmDelete()} onCancel={() => setPendingDelete(null)} />
      )}
    </aside>
  );
};
