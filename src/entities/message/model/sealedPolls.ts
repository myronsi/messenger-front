import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { EntityId } from '@/shared/api/entityId';
import type { Translations } from '@/shared/contexts/LanguageContext';
import {
  emptyTally, maskOf, mergeVotes, nextCounter, openAnswer, pollKeyBytes, readVote, resultsOf, sealVote,
  type PollResults, type PollShape, type QuizAnswer, type SealedPollContent, type Tally,
} from '@/shared/e2eePolls';
import { encryptionUserId } from '@/shared/lib/encryptedText';
import { toast } from '@/shared/ui/sonner';
import { fetchSealedVotes, voteSealedPoll } from '../api/sealedPollApi';
import { pollErrorText, type PollTarget } from './pollActions';
import { notifySealedPollUpdated } from './pollUpdates';
import type { SealedPoll } from './richTypes';

type OwnVote = Awaited<ReturnType<typeof readVote>>;

const tallies = new Map<string, Tally>();
const tried = new Map<string, number>();
const loading = new Set<string>();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const shapeOf = (content: SealedPollContent): PollShape => ({
  optionCount: content.options.length, multiple: content.multiple_answers, anonymous: content.anonymous,
});

const keyOf = (target: PollTarget, content: SealedPollContent) => `${target.chatId}|${target.messageId}|${encryptionUserId() ?? ''}|${content.poll_key}`;

const load = (key: string, target: PollTarget, content: SealedPollContent) => {
  loading.add(key);
  void (async () => {
    const page = await fetchSealedVotes(target.chatId, target.messageId, tallies.get(key)?.version ?? 0);
    if (!page.visible) return;
    tallies.set(key, await mergeVotes(tallies.get(key) ?? emptyTally(), page, pollKeyBytes(content.poll_key), shapeOf(content)));
  })().catch(() => undefined).finally(() => {
    loading.delete(key);
    notify();
  });
};

export const useSealedPollResults = (target: PollTarget | null, content: SealedPollContent | null, sealed: SealedPoll): PollResults | null => {
  const key = target && content ? keyOf(target, content) : null;
  const tally = useSyncExternalStore(subscribe, () => (key ? tallies.get(key) : undefined));
  useEffect(() => {
    if (!key || !target || !content || !sealed.votes_visible || loading.has(key)) return;
    if ((tallies.get(key)?.version ?? -1) >= sealed.version || (tried.get(key) ?? -1) >= sealed.version) return;
    tried.set(key, sealed.version);
    load(key, target, content);
  });
  const optionCount = content?.options.length ?? 0;
  return useMemo(() => (sealed.votes_visible && tally ? resultsOf(tally, optionCount) : null), [sealed.votes_visible, tally, optionCount]);
};

export const useOwnSealedVote = (content: SealedPollContent | null, sealed: SealedPoll) => {
  const [own, setOwn] = useState<{ ciphertext: string; vote: OwnVote } | null>(null);
  const myVote = sealed.my_vote;
  useEffect(() => {
    if (!content || !myVote) return undefined;
    let live = true;
    const voterId = content.anonymous ? undefined : encryptionUserId() ?? undefined;
    void readVote(pollKeyBytes(content.poll_key), shapeOf(content), myVote, voterId).then((vote) => { if (live) setOwn({ ciphertext: myVote, vote }); });
    return () => { live = false; };
  }, [content, myVote]);
  return own && own.ciphertext === myVote ? own.vote : null;
};

export const useQuizAnswer = (content: SealedPollContent | null, sealed: SealedPoll) => {
  const [opened, setOpened] = useState<{ key: string; answer: QuizAnswer | null } | null>(null);
  const revealKey = sealed.reveal_key;
  useEffect(() => {
    if (!content?.quiz || !revealKey) return undefined;
    let live = true;
    void openAnswer(content.sealed_answer, revealKey, content.options.length).then((answer) => { if (live) setOpened({ key: revealKey, answer }); });
    return () => { live = false; };
  }, [content, revealKey]);
  return opened && opened.key === revealKey ? opened.answer : null;
};

export const submitSealedVote = async (
  target: PollTarget, content: SealedPollContent | null, options: number[] | null, previous: OwnVote, words: Translations['polls'],
) => {
  try {
    const voterId = content?.anonymous ? null : encryptionUserId();
    if (options && (!content || (!content.anonymous && !voterId))) throw new Error('The vote cannot be sealed on this device.');
    const ciphertext = options && content
      ? await sealVote(pollKeyBytes(content.poll_key), { mask: maskOf(options), counter: nextCounter(previous?.counter ?? null), voterId })
      : null;
    notifySealedPollUpdated(target.chatId, target.messageId, await voteSealedPoll(target.chatId, target.messageId, ciphertext));
    return true;
  } catch (error) {
    toast.error(pollErrorText(error, words, words.voteFailed));
    return false;
  }
};

export const takeBackSealedVote = (target: PollTarget, words: Translations['polls']) => submitSealedVote(target, null, null, null, words);

export const forgetSealedPolls = (chatId?: EntityId) => {
  const prefix = chatId === undefined ? '' : `${chatId}|`;
  for (const key of [...tallies.keys()]) if (key.startsWith(prefix)) tallies.delete(key);
  for (const key of [...tried.keys()]) if (key.startsWith(prefix)) tried.delete(key);
  notify();
};
