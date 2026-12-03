import { useMemo, useRef } from 'react';
import { Flag, Loader2 } from 'lucide-react';
import { useGetPublicChannelPostsQuery, type GroupPreview } from '@/entities/group';
import { MessageItem, asChannelPost, isVisualMediaMessage, requestContentReport, type Message } from '@/entities/message';
import type { SocketSender } from '@/shared/api/realtime';
import { messageModel } from '@/shared/api/goModels';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { useFileTypes } from '@/shared/contexts/fileTypesConfig';
import { formatDateLabel, formatTime } from '@/shared/utils/dateFormatters';
import { Button } from '@/shared/ui/button';

interface Props {
  preview: GroupPreview;
  name: string;
}

const noop = () => undefined;

export const ChannelPreview = ({ preview, name }: Props) => {
  const { translations, language } = useLanguage();
  const t = translations.channelSettings.preview;
  const { getFileTypeConfig } = useFileTypes();
  const { data, isLoading, isError, refetch } = useGetPublicChannelPostsQuery(name);
  const refs = useRef<{ [key: string]: HTMLDivElement | null }>({});
  const marker = useRef<HTMLDivElement | null>(null);
  const socket = useRef<SocketSender | null>(null);
  const { group } = preview;
  const posts = useMemo(() => (data ?? []).map((item) => asChannelPost(
    messageModel(item) as unknown as Message, { name: group.name, avatarUrl: group.avatar_url ?? undefined },
  )), [data, group.avatar_url, group.name]);
  const chatId = data?.[0]?.chat_id;
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);

  return (
    <section data-testid="channel-preview" aria-label={t.title} className="mt-4 space-y-2">
      <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t.title}</h2>
      {isLoading && (
        <div role="status" className="flex justify-center py-6">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label={translations.loading} />
        </div>
      )}
      {isError && (
        <div role="alert" className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
          {t.failed}<Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>{t.retry}</Button>
        </div>
      )}
      {data && !posts.length && <p className="py-6 text-center text-sm text-muted-foreground">{t.empty}</p>}
      <div className="space-y-1">
        {posts.map((post, index) => (
          <div key={post.id} data-testid="channel-preview-post" className="group/post relative">
            <MessageItem message={post} prevMessage={posts[index - 1] ?? null} nextMessage={posts[index + 1] ?? null}
              replyMessage={post.reply_preview} userId="" isGroup isImage={isVisualMediaMessage(post)} isMobile={false}
              showNewMessagesMarker={false} nextShowsNewMessagesMarker={false} translations={translations} interlocutorDeleted
              isHighlighted={false} isContextHighlighted={false} messageRefs={refs} firstUnreadMarkerRef={marker}
              getFormattedDateLabel={(timestamp) => formatDateLabel(timestamp, language, today, yesterday)}
              getMessageTime={(timestamp) => formatTime(timestamp, language)} isOwnMessage={() => false}
              getFileTypeConfig={getFileTypeConfig} renderMessageContent={(item) => (typeof item.content === 'string' ? item.content : undefined)}
              onPlayAudio={noop} onMessageClick={noop} onClick={noop} onAvatarClick={noop} onReplyClick={noop}
              setTempHighlightedMessageId={noop} wsRef={socket} />
            {chatId && !post.is_deleted && (
              <button type="button" aria-label={t.report} title={t.report} data-testid="channel-preview-report"
                onClick={() => requestContentReport({ kind: 'message', chatId, messageId: post.id, name: group.name })}
                className="absolute right-0 top-1 rounded-full p-1.5 text-muted-foreground opacity-60 transition-opacity hover:bg-accent hover:opacity-100 focus-visible:opacity-100">
                <Flag className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>
      {posts.length > 0 && <p className="px-1 pt-2 text-center text-xs text-muted-foreground">{t.readOnly}</p>}
    </section>
  );
};
