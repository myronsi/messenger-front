import { useId, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { useGetGroupDetailsQuery } from '@/entities/chat';
import type { EntityId } from '@/shared/api/entityId';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { resolveMediaUrl } from '@/shared/lib/resolveMediaUrl';
import { AuthenticatedImage } from '@/shared/ui/AuthenticatedImage';
import { Button } from '@/shared/ui/button';
import { EmojiText } from '@/shared/ui/CustomEmoji';
import { Switch } from '@/shared/ui/switch';
import { toast } from '@/shared/ui/sonner';
import {
  COMMENT_SLOW_MODES, useGetCommentBansQuery, useSetCommentNotificationsMutation, useUnbanCommenterMutation, useUpdateChannelCommentsMutation,
  type CommentSlowMode,
} from '../api/commentsApi';
import { slowModeLabel } from '../model/commentErrors';
import type { CommentRole } from './CommentThreadPanel';

interface Props {
  chatId: EntityId;
  role: CommentRole;
}

const Heading = ({ children }: { children: ReactNode }) => (
  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{children}</h3>
);

const SwitchRow = ({ label, hint, checked, disabled, onChange, testId }: {
  label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (next: boolean) => void; testId: string;
}) => {
  const id = useId();
  return (
    <div className="flex items-start gap-3 px-3 py-3">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-sm text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </label>
      <Switch id={id} data-testid={testId} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
};

export const ChannelCommentSettings = ({ chatId, role }: Props) => {
  const { translations } = useLanguage();
  const t = translations.channelComments;
  const s = t.settings;
  const manages = role === 'owner' || role === 'admin';
  const { data: details } = useGetGroupDetailsQuery(chatId);
  const [update, { isLoading: saving }] = useUpdateChannelCommentsMutation();
  const [setNotify, { isLoading: savingNotify }] = useSetCommentNotificationsMutation();
  const [draft, setDraft] = useState<{ enabled?: boolean; slow?: CommentSlowMode; notify?: boolean }>({});
  const enabled = draft.enabled ?? details?.comments_enabled ?? true;
  const slow = draft.slow ?? details?.comment_slow_mode ?? 0;
  const notify = draft.notify ?? details?.notify_comments ?? false;
  const bans = useGetCommentBansQuery(chatId, { refetchOnMountOrArgChange: true });
  const [unban, { isLoading: unbanning, originalArgs }] = useUnbanCommenterMutation();

  const save = async (patch: { comments_enabled?: boolean; comment_slow_mode?: CommentSlowMode }) => {
    setDraft((current) => ({
      ...current,
      ...(patch.comments_enabled === undefined ? {} : { enabled: patch.comments_enabled }),
      ...(patch.comment_slow_mode === undefined ? {} : { slow: patch.comment_slow_mode }),
    }));
    try {
      await update({ chatId, ...patch }).unwrap();
    } catch {
      setDraft({});
      toast(s.saveFailed);
    }
  };

  const saveNotify = async (next: boolean) => {
    setDraft((current) => ({ ...current, notify: next }));
    try {
      await setNotify({ chatId, enabled: next }).unwrap();
    } catch {
      setDraft((current) => ({ ...current, notify: undefined }));
      toast(s.saveFailed);
    }
  };

  return (
    <div data-testid="channel-comment-settings" className="space-y-5">
      {manages && (
        <section className="space-y-2">
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            <SwitchRow testId="comments-enabled" label={s.enabled} hint={s.enabledHint} checked={enabled} disabled={saving}
              onChange={(next) => void save({ comments_enabled: next })} />
          </div>
        </section>
      )}
      {manages && (
        <section className="space-y-2">
          <Heading>{s.slowMode}</Heading>
          <div role="radiogroup" aria-label={s.slowMode} className="flex flex-wrap gap-2">
            {COMMENT_SLOW_MODES.map((value) => (
              <button key={value} type="button" role="radio" aria-checked={slow === value} data-testid={`slow-mode-${value}`}
                disabled={!enabled || saving} onClick={() => void save({ comment_slow_mode: value })}
                className={`rounded-full border px-3 py-1.5 text-sm transition-colors disabled:opacity-50 ${
                  slow === value ? 'border-primary bg-primary/10 text-primary' : 'border-border text-foreground hover:bg-accent'}`}>
                {value === 0 ? s.off : slowModeLabel(value, t.units)}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{s.slowModeHint}</p>
        </section>
      )}
      {manages && (
        <section className="overflow-hidden rounded-lg border border-border bg-card">
          <SwitchRow testId="comment-notifications" label={s.notify} hint={s.notifyHint} checked={notify} disabled={savingNotify}
            onChange={(next) => void saveNotify(next)} />
        </section>
      )}
      <section className="space-y-2">
        <Heading>{s.bans}</Heading>
        <p className="text-xs text-muted-foreground">{s.bansHint}</p>
        {bans.isLoading && (
          <div role="status" className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label={translations.loading} /></div>
        )}
        {bans.isError && (
          <div role="alert" className="flex flex-col items-center gap-2 py-4 text-sm text-muted-foreground">
            {t.actionFailed}<Button type="button" variant="outline" size="sm" onClick={() => void bans.refetch()}>{t.retry}</Button>
          </div>
        )}
        {bans.data && (bans.data.length ? (
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {bans.data.map(({ user }) => (
              <li key={user.id} data-testid="comment-ban" className="flex items-center gap-3 px-3 py-2.5">
                <AuthenticatedImage src={resolveMediaUrl(user.avatar_url)} initialsFrom={user.display_name} alt=""
                  className="h-9 w-9 shrink-0 rounded-full object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium"><EmojiText text={user.display_name} /></p>
                  <p className="truncate text-xs text-muted-foreground">@{user.username}</p>
                </div>
                <Button type="button" size="sm" variant="outline" disabled={unbanning && originalArgs?.userId === user.id}
                  onClick={() => void unban({ chatId, userId: user.id }).unwrap().catch(() => toast(t.actionFailed))}>{s.unban}</Button>
              </li>
            ))}
          </ul>
        ) : <p className="py-3 text-center text-sm text-muted-foreground">{s.noBans}</p>)}
      </section>
    </div>
  );
};
