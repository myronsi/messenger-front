import type { components } from '@/shared/api/generated/schema';
import type { ReactionInfo } from './types';

export type ReactionCountInfo = components['schemas']['ReactionCount'];

export const MAX_VISIBLE_REACTIONS = 5;

export interface ReactionGroup {
  reaction: string;
  count: number;
  users: ReactionInfo[];
  lastAddedIndex: number;
}

export const groupAndSortReactions = (reactions: ReactionInfo[] | null | undefined): ReactionGroup[] => {
  const groups = new Map<string, ReactionGroup>();

  (reactions ?? []).forEach((item, index) => {
    if (!item?.reaction) return;
    const existing = groups.get(item.reaction);
    if (existing) {
      existing.count += 1;
      existing.users.push(item);
      existing.lastAddedIndex = index;
    } else {
      groups.set(item.reaction, { reaction: item.reaction, count: 1, users: [item], lastAddedIndex: index });
    }
  });

  return Array.from(groups.values()).sort(
    (a, b) => b.count - a.count || b.lastAddedIndex - a.lastAddedIndex
  );
};

/** Splits sorted groups into the ones shown directly and the ones collapsed into the "+N" indicator. */
export const splitVisibleReactions = (groups: ReactionGroup[], maxVisible: number = MAX_VISIBLE_REACTIONS) => ({
  visible: groups.slice(0, maxVisible),
  hidden: groups.slice(maxVisible),
});

export const channelReactionGroups = (
  counts: ReactionCountInfo[], own: ReactionInfo[] | null | undefined,
): ReactionGroup[] => {
  const groups = counts.filter((item) => item.emoji && item.count > 0)
    .map((item, index) => ({ reaction: item.emoji, count: item.count, users: [] as ReactionInfo[], lastAddedIndex: -index }));
  (own ?? []).forEach((item) => {
    if (!item?.reaction) return;
    const group = groups.find((entry) => entry.reaction === item.reaction);
    if (group) group.users.push(item);
    else groups.push({ reaction: item.reaction, count: 1, users: [item], lastAddedIndex: -groups.length });
  });
  return groups.sort((a, b) => b.count - a.count || b.lastAddedIndex - a.lastAddedIndex);
};

export const withCountChange = (counts: ReactionCountInfo[], emoji: string, delta: 1 | -1): ReactionCountInfo[] => {
  const found = counts.some((item) => item.emoji === emoji);
  const next = found
    ? counts.map((item) => (item.emoji === emoji ? { ...item, count: item.count + delta } : item))
    : delta > 0 ? [...counts, { emoji, count: 1 }] : counts;
  return next.filter((item) => item.count > 0).sort((a, b) => b.count - a.count);
};
