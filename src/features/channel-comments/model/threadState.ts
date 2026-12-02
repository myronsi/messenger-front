import type { Message } from '@/entities/message';
import type { EntityId } from '@/shared/api/entityId';
import type { CommentPage } from '../api/commentsApi';

export interface CommentLane {
  items: Message[];
  next: string | null;
  earlier: string | null;
  loading: boolean;
  loaded: boolean;
  failed: boolean;
}

export interface ThreadState {
  postId: string;
  top: CommentLane;
  replies: Record<string, CommentLane>;
  counted: Record<string, true>;
}

export interface StatsItem {
  message_id: EntityId;
  view_count?: number;
  reaction_counts?: Message['reaction_counts'];
  comment_count?: number;
  comments_enabled?: boolean;
}

export const emptyLane = (): CommentLane => ({ items: [], next: null, earlier: null, loading: false, loaded: false, failed: false });

export const initialThread = (postId: EntityId): ThreadState => ({ postId: String(postId), top: emptyLane(), replies: {}, counted: {} });

const byId = (a: Message, b: Message) => {
  const left = BigInt(String(a.id)), right = BigInt(String(b.id));
  return left < right ? -1 : left > right ? 1 : 0;
};

const merge = (items: Message[], incoming: Message[]) => {
  const map = new Map(items.map((item) => [String(item.id), item]));
  incoming.forEach((item) => map.set(String(item.id), { ...map.get(String(item.id)), ...item }));
  return [...map.values()].sort(byId);
};

export type PageDirection = 'replace' | 'newer' | 'earlier';

const withPage = (lane: CommentLane, page: CommentPage, direction: PageDirection): CommentLane => ({
  items: direction === 'replace' ? [...page.items].sort(byId) : merge(lane.items, page.items),
  next: direction === 'earlier' ? lane.next : page.next,
  earlier: direction === 'newer' ? lane.earlier : page.earlier,
  loading: false,
  loaded: true,
  failed: false,
});

const laneKey = (parentId: EntityId | null | undefined) => (parentId == null ? null : String(parentId));

const updateLane = (state: ThreadState, parentId: string | null, update: (lane: CommentLane) => CommentLane): ThreadState => (
  parentId === null
    ? { ...state, top: update(state.top) }
    : { ...state, replies: { ...state.replies, [parentId]: update(state.replies[parentId] ?? emptyLane()) } }
);

export const startLoading = (state: ThreadState, parentId: EntityId | null) => (
  updateLane(state, laneKey(parentId), (lane) => ({ ...lane, loading: true, failed: false }))
);

export const failLoading = (state: ThreadState, parentId: EntityId | null) => (
  updateLane(state, laneKey(parentId), (lane) => ({ ...lane, loading: false, failed: true }))
);

export const applyPage = (state: ThreadState, parentId: EntityId | null, page: CommentPage, direction: PageDirection): ThreadState => {
  const counted = { ...state.counted };
  page.items.forEach((item) => { counted[String(item.id)] = true; });
  return { ...updateLane(state, laneKey(parentId), (lane) => withPage(lane, page, direction)), counted };
};

const changeCount = (state: ThreadState, commentId: string, delta: number): ThreadState => {
  const bump = (item: Message) => (String(item.id) === commentId ? { ...item, comment_count: Math.max(0, (item.comment_count ?? 0) + delta) } : item);
  return { ...state, top: { ...state.top, items: state.top.items.map(bump) } };
};

export const findComment = (state: ThreadState, id: EntityId): Message | undefined => {
  const key = String(id);
  return state.top.items.find((item) => String(item.id) === key)
    ?? Object.values(state.replies).flatMap((lane) => lane.items).find((item) => String(item.id) === key);
};

export const addComment = (state: ThreadState, comment: Message, own = false): ThreadState => {
  if (String(comment.thread_root_id ?? '') !== state.postId) return state;
  const id = String(comment.id);
  const parent = laneKey(comment.parent_id);
  const lane = parent === null ? state.top : state.replies[parent];
  const known = !!state.counted[id];
  let next = state;
  if (lane?.loaded && (own || !lane.next)) next = updateLane(next, parent, (current) => ({ ...current, items: merge(current.items, [comment]) }));
  else if (lane && findComment(state, id)) next = updateLane(next, parent, (current) => ({ ...current, items: merge(current.items, [comment]) }));
  if (known) return next;
  next = { ...next, counted: { ...next.counted, [id]: true } };
  return parent === null ? next : changeCount(next, parent, 1);
};

export const editComment = (state: ThreadState, comment: Message): ThreadState => {
  const id = String(comment.id);
  if (!findComment(state, id)) return state;
  const patch = (lane: CommentLane) => ({
    ...lane,
    items: lane.items.map((item) => (String(item.id) === id
      ? { ...item, content: comment.content, edited_at: comment.edited_at, reply_preview: comment.reply_preview ?? item.reply_preview }
      : item)),
  });
  return {
    ...state,
    top: patch(state.top),
    replies: Object.fromEntries(Object.entries(state.replies).map(([key, lane]) => [key, patch(lane)])),
  };
};

export const removeComment = (state: ThreadState, id: EntityId): ThreadState => {
  const key = String(id);
  const target = findComment(state, key);
  if (!target) return state;
  const drop = (lane: CommentLane) => ({ ...lane, items: lane.items.filter((item) => String(item.id) !== key) });
  const replies = Object.fromEntries(Object.entries(state.replies)
    .filter(([parent]) => parent !== key)
    .map(([parent, lane]) => [parent, drop(lane)]));
  const next = { ...state, top: drop(state.top), replies };
  return target.parent_id == null ? next : changeCount(next, String(target.parent_id), -1);
};

export const applyThreadStats = (state: ThreadState, items: StatsItem[]): ThreadState => {
  const stats = new Map(items.map((item) => [String(item.message_id), item]));
  let changed = false;
  const patch = (lane: CommentLane) => {
    let laneChanged = false;
    const list = lane.items.map((item) => {
      const found = stats.get(String(item.id));
      if (!found) return item;
      laneChanged = true;
      return {
        ...item,
        ...(found.view_count === undefined ? {} : { view_count: found.view_count }),
        ...(found.reaction_counts === undefined ? {} : { reaction_counts: found.reaction_counts }),
        ...(found.comment_count === undefined || item.parent_id != null ? {} : { comment_count: found.comment_count }),
      };
    });
    if (!laneChanged) return lane;
    changed = true;
    return { ...lane, items: list };
  };
  const top = patch(state.top);
  const replies = Object.fromEntries(Object.entries(state.replies).map(([key, lane]) => [key, patch(lane)]));
  return changed ? { ...state, top, replies } : state;
};

export const replyCount = (comment: Message) => comment.comment_count ?? 0;
