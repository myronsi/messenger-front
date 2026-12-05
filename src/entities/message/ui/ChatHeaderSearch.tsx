import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, List, Loader2, Search, X } from 'lucide-react';
import { isPersistedId, type EntityId } from '@/shared/api/entityId';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { setSearchHighlight } from '@/shared/lib/searchHighlight';
import { useIsMobile } from '@/shared/hooks/use-mobile';
import { useSearchChatMessagesQuery } from '../api/messageApi';
import { useOlderHistory } from '../api/olderHistory';
import type { ChatSearchResult } from '../model/types';
import { ChatSearchResultsList } from './ChatSearchResultsList';
import { DeviceSearchBar } from './DeviceSearchBar';

const DEBOUNCE_MS = 250;
const REFRESH_EVERY = 500;

interface ChatHeaderSearchProps {
  chatId: EntityId;
  onClose: () => void;
  onJumpToMessage: (messageId: EntityId) => void;
  channel?: boolean;
  encrypted?: boolean;
  onOpenComment?: (comment: ChatSearchResult) => void;
}

type ChannelScope = 'posts' | 'comments';

const ChatHeaderSearch: React.FC<ChatHeaderSearchProps> = ({ chatId, onClose, onJumpToMessage, channel = false, encrypted = false, onOpenComment }) => {
  const { translations } = useLanguage();
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');
  const [index, setIndex] = useState(0);
  const [showList, setShowList] = useState(false);
  const isMobile = useIsMobile();
  const inputRef = useRef<HTMLInputElement>(null);
  const [scope, setScope] = useState<ChannelScope>('posts');
  const jumpRef = useRef<(result: ChatSearchResult) => void>(() => undefined);
  jumpRef.current = (result: ChatSearchResult) => {
    if (result.thread_root_id && onOpenComment) onOpenComment(result);
    else onJumpToMessage(result.id);
  };
  const { currentData, isFetching, error, refetch } = useSearchChatMessagesQuery(
    { chatId, query: searched, ...(channel ? { scope } : {}), ...(encrypted ? { onDevice: true } : {}) }, { skip: !isPersistedId(chatId) || !searched },
  );
  const older = useOlderHistory(chatId);
  const refreshStep = older.status === 'running' ? Math.floor(older.loaded / REFRESH_EVERY) : older.status;
  const refreshRef = useRef<(() => void) | null>(null);
  refreshRef.current = encrypted && searched && isPersistedId(chatId) ? () => { void refetch(); } : null;
  useEffect(() => { refreshRef.current?.(); }, [refreshStep]);
  const results = searched ? currentData?.results ?? [] : [];
  const total = results.length;
  const resultsRef = useRef(results);
  resultsRef.current = results;

  useEffect(() => { inputRef.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => () => setSearchHighlight(''), []);
  useEffect(() => {
    const timer = window.setTimeout(() => setSearched(query.trim()), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    setSearchHighlight(searched);
    setIndex(0);
  }, [searched, scope]);
  const firstId = results[0]?.id;
  useEffect(() => {
    const first = resultsRef.current[0];
    if (firstId === undefined || !first) return;
    setIndex(0);
    jumpRef.current(first);
  }, [firstId, searched, scope]);

  const select = (next: number) => {
    setIndex(next);
    jumpRef.current(results[next]);
  };

  const go = (step: 1 | -1) => {
    if (!total) return;
    const next = Math.min(Math.max(index + step, 0), total - 1);
    if (next !== index) select(next);
  };

  const status = !searched ? '' : error ? translations.errorLoadingMessages || 'Error'
    : total ? `${index + 1} / ${total}` : isFetching ? '' : translations.noSearchResults || 'No results';
  const navButton = 'motion-press shrink-0 rounded-full p-2 transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-30';

  const scopeButton = (value: ChannelScope, label: string) => (
    <button type="button" role="radio" aria-checked={scope === value} data-testid={`chat-search-scope-${value}`} onClick={() => { setScope(value); inputRef.current?.focus({ preventScroll: true }); }}
      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
        scope === value ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-accent'}`}>
      {label}
    </button>
  );

  return (
    <>
    <div data-testid="chat-header-search" className="motion-panel-in relative z-60 flex h-[72px] shrink-0 items-center gap-1 border-b border-border bg-background px-4 sm:px-6">
      {showList && total > 0 && (
        <ChatSearchResultsList results={results} query={searched} activeIndex={index}
          onSelect={(next) => { select(next); if (isMobile) setShowList(false); }} />
      )}
      <div className="mr-1 flex min-w-0 flex-1 items-center gap-2 rounded-full bg-accent px-3 py-2">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') { if (showList && total) setShowList(false); else onClose(); }
            else if (event.key === 'Enter') { event.preventDefault(); go(event.shiftKey ? -1 : 1); }
          }}
          placeholder={translations.searchInChat || 'Search in chat'}
          aria-label={translations.searchInChat || 'Search in chat'}
          className="min-w-0 flex-1 bg-transparent text-sm outline-hidden"
        />
        {isFetching && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
        {status && <span data-testid="chat-search-status" aria-live="polite" className="shrink-0 text-xs tabular-nums text-muted-foreground">{status}</span>}
      </div>
      <button type="button" onClick={() => setShowList((open) => !open)} disabled={!total} aria-pressed={showList}
        aria-label={translations.searchResultsList} title={translations.searchResultsList} className={`${navButton} ${showList ? 'bg-accent' : ''}`}>
        <List className="h-5 w-5" />
      </button>
      <button type="button" onClick={() => go(1)} disabled={index >= total - 1} aria-label={translations.olderSearchResult} className={navButton}>
        <ChevronUp className="h-5 w-5" />
      </button>
      <button type="button" onClick={() => go(-1)} disabled={index <= 0} aria-label={translations.newerSearchResult} className={navButton}>
        <ChevronDown className="h-5 w-5" />
      </button>
      <button type="button" onClick={onClose} aria-label={translations.close || 'Close'} className="motion-press shrink-0 rounded-full p-2 transition-colors hover:bg-accent">
        <X className="h-5 w-5" />
      </button>
    </div>
    {(encrypted || currentData?.on_device) && <DeviceSearchBar chatId={chatId} encrypted={encrypted} />}
    {channel && (
      <div role="radiogroup" aria-label={translations.channelComments.search.scope} data-testid="chat-search-scope"
        className="motion-panel-in relative z-59 flex shrink-0 items-center gap-2 border-b border-border bg-background px-4 py-2 sm:px-6">
        {scopeButton('posts', translations.channelComments.search.posts)}
        {scopeButton('comments', translations.channelComments.search.comments)}
      </div>
    )}
    </>
  );
};

export default ChatHeaderSearch;
