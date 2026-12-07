import type { CryptoRuntime } from './cryptoRuntime';
import { trackGroupMembers } from './groupKeys';
import {
  awaitHistory, PENDING_MS, pendingHistory, receiveHistory, shareHistory, type DownloadBundle, type UploadBundle,
} from './historyBundles';
import type { KeyApi } from './keyApi';

export type JoinKind = 'member_added' | 'member_joined';

export interface JoinLine {
  chatId: string;
  messageId: string;
  kind: JoinKind;
  byLink: boolean;
  memberId: string;
  invitedBy: string;
  at: number;
}

export interface GroupFacts {
  encrypted: boolean;
  historyForLinkJoins: boolean;
  memberIds: string[];
  managerIds: string[];
  myHistoryPending: boolean;
}

export interface HistorySharingApi {
  encryptedGroups(): Promise<string[]>;
  joinLines(chatId: string, since: number): Promise<JoinLine[]>;
  group(chatId: string): Promise<GroupFacts | null>;
  historyRequests(chatId: string): Promise<string[]>;
  requestDone(chatId: string, userId: string): Promise<void>;
  upload: UploadBundle;
  download: DownloadBundle;
}

export interface SharedMarks {
  has(key: string): boolean;
  add(key: string): void;
}

export interface HistorySharingDeps {
  runtime: Pick<CryptoRuntime, 'use'>;
  send: KeyApi['send'];
  api: HistorySharingApi;
  marks: SharedMarks;
  ownId: () => string | null;
  now: () => number;
  onProgress?: (chatId: string, percent: number) => void;
  onTooLarge?: (size: number) => void;
}

export const createHistorySharing = ({ runtime, send, api, marks, ownId, now, onProgress, onTooLarge }: HistorySharingDeps) => {
  const waitingForJoin = new Set<string>();
  const requested = new Set<string>();
  const received = new Set<string>();
  const listeners = new Set<() => void>();
  let queue: Promise<unknown> = Promise.resolve();
  let receiving: Promise<number> | null = null;

  const changed = () => listeners.forEach((listener) => listener());

  const setWaiting = (chatId: string, waiting: boolean) => {
    if (waitingForJoin.has(chatId) === waiting) return;
    if (waiting) waitingForJoin.add(chatId);
    else waitingForJoin.delete(chatId);
    changed();
  };

  const serial = <T,>(task: () => Promise<T>) => {
    const run = queue.then(task);
    queue = run.catch(() => undefined);
    return run;
  };

  const share = async (chatId: string, recipientId: string) => {
    const result = await shareHistory(runtime, send, api.upload, {
      chatId, recipientId, onProgress: onProgress ? (percent) => onProgress(chatId, percent) : undefined,
    });
    if (result.kind === 'too_large') onTooLarge?.(result.size);
    return result;
  };

  const shareForJoin = async (line: JoinLine, me: string) => {
    const key = `share:${line.chatId}:${line.memberId}:${line.messageId}`;
    if (line.invitedBy !== me || line.memberId === me || marks.has(key) || now() - line.at > PENDING_MS) return;
    const group = await api.group(line.chatId);
    const allowed = !!group?.encrypted && (!line.byLink || group.historyForLinkJoins)
      && group.memberIds.includes(me) && group.memberIds.includes(line.memberId);
    if (allowed) await share(line.chatId, line.memberId);
    marks.add(key);
  };

  const awaitForJoin = async (line: JoinLine, me: string) => {
    const key = `await:${line.chatId}:${line.messageId}`;
    if (line.memberId !== me || line.invitedBy === me || marks.has(key) || now() - line.at > PENDING_MS) return;
    await awaitHistory(runtime, line.chatId, line.invitedBy);
    marks.add(key);
    setWaiting(line.chatId, true);
  };

  const answer = async (chatId: string, group: GroupFacts, me: string, only?: string[]) => {
    if (!group.encrypted || !group.managerIds.includes(me)) return;
    const open = await api.historyRequests(chatId);
    for (const userId of only ? open.filter((id) => only.includes(id)) : open) {
      if (userId === me || !group.memberIds.includes(userId)) continue;
      await share(chatId, userId);
      await api.requestDone(chatId, userId);
    }
  };

  const handleLine = (line: JoinLine) => serial(async () => {
    const me = ownId();
    if (!me) return;
    await shareForJoin(line, me);
    await awaitForJoin(line, me);
  });

  const answerRequests = (chatId: string, userIds?: string[]) => serial(async () => {
    const me = ownId();
    const group = await api.group(chatId);
    if (me && group) await answer(chatId, group, me, userIds);
  });

  const noteHistoryPending = (chatId: string, pending: boolean) => {
    if (!pending || received.has(chatId) || requested.has(chatId)) return;
    requested.add(chatId);
    changed();
  };

  const receiveNow = async () => {
    receiving = null;
    let imported = 0;
    const senders = new Map<string, Set<string>>();
    for (const pending of await pendingHistory(runtime, now())) senders.set(pending.chatId, new Set([pending.inviterId]));
    for (const chatId of [...waitingForJoin]) {
      if (!senders.has(chatId)) setWaiting(chatId, false);
    }
    for (const chatId of requested) {
      const group = await api.group(chatId);
      if (group) senders.set(chatId, new Set([...(senders.get(chatId) ?? []), ...group.managerIds]));
    }
    for (const [chatId, from] of senders) {
      if (!requested.has(chatId)) setWaiting(chatId, true);
      const result = await receiveHistory(runtime, send, api.download, chatId, [...from]).catch(() => 'waiting' as const);
      if (result !== 'imported') continue;
      imported += 1;
      received.add(chatId);
      if (requested.delete(chatId)) changed();
      setWaiting(chatId, false);
    }
    return imported;
  };

  const receive = () => {
    receiving ??= serial(receiveNow);
    return receiving;
  };

  const catchUp = () => serial(async () => {
    const me = ownId();
    if (!me) return;
    const groups: [string, GroupFacts][] = [];
    for (const chatId of await api.encryptedGroups()) {
      const group = await api.group(chatId);
      if (group?.encrypted) groups.push([chatId, group]);
    }
    const members = [...new Set(groups.flatMap(([, group]) => group.memberIds))];
    if (members.length) await trackGroupMembers(runtime, send, members).catch(() => undefined);
    for (const [chatId, group] of groups) {
      if (group.myHistoryPending) noteHistoryPending(chatId, true);
      for (const line of await api.joinLines(chatId, now() - PENDING_MS)) {
        await shareForJoin(line, me);
        await awaitForJoin(line, me);
      }
      await answer(chatId, group, me);
    }
  });

  return {
    handleLine,
    answerRequests,
    receive,
    catchUp,
    noteHistoryPending,
    waitingForJoin: (chatId: string) => waitingForJoin.has(chatId),
    historyRequested: (chatId: string) => requested.has(chatId),
    historyReceived: (chatId: string) => received.has(chatId),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    reset() {
      waitingForJoin.clear();
      requested.clear();
      received.clear();
      changed();
    },
  };
};

export type HistorySharing = ReturnType<typeof createHistorySharing>;
