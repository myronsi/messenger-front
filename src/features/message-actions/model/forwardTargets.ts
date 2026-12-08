import type { EntityId } from '@/shared/api/entityId';
import {
  ForwardCancelled, ForwardNotPossible, forwardByApp, forwardPayload, needsApp, withSharedDownloads,
  type AppForwardDeps, type ForwardChat, type ForwardPayload, type ForwardRequestIds, type ForwardSource,
} from './appForward';

export type FailureReason = 'refused' | 'limited' | 'unreadable' | 'unsupported' | 'cancelled' | 'failed';

export type TargetState =
  | { status: 'sending'; progress: number }
  | { status: 'done' }
  | { status: 'failed'; reason: FailureReason };

export interface ServerForwardResult {
  failed: { chat_id: EntityId; reason?: string }[];
}

export interface ForwardRun {
  source: ForwardSource;
  targets: ForwardChat[];
  deps: AppForwardDeps;
  requestIds: ForwardRequestIds;
  serverForward: (sourceMessageId: EntityId, targetChatIds: EntityId[]) => Promise<ServerForwardResult>;
  signalOf: (targetId: EntityId) => AbortSignal | undefined;
  onState: (targetId: EntityId, state: TargetState) => void;
}

const statusOf = (caught: unknown) => {
  if (typeof caught !== 'object' || caught === null) return undefined;
  const value = (caught as { status?: unknown }).status;
  return typeof value === 'number' ? value : undefined;
};

export const failureOf = (caught: unknown): FailureReason => {
  if (caught instanceof ForwardCancelled || (caught instanceof DOMException && caught.name === 'AbortError')) return 'cancelled';
  if (caught instanceof ForwardNotPossible) return caught.reason === 'unreadable' ? 'unreadable' : 'unsupported';
  const status = statusOf(caught);
  if (status === 429) return 'limited';
  if (status === 403 || status === 409 || status === 422) return 'refused';
  return 'failed';
};

const viaServer = async ({ source, serverForward, onState }: ForwardRun, targets: ForwardChat[]) => {
  if (!targets.length) return;
  targets.forEach((target) => onState(target.id, { status: 'sending', progress: 0 }));
  try {
    const { failed } = await serverForward(source.message.id, targets.map((target) => target.id));
    const refused = new Set(failed.map((failure) => String(failure.chat_id)));
    targets.forEach((target) => onState(target.id, refused.has(String(target.id)) ? { status: 'failed', reason: 'refused' } : { status: 'done' }));
  } catch (caught) {
    targets.forEach((target) => onState(target.id, { status: 'failed', reason: failureOf(caught) }));
  }
};

const viaApp = async (run: ForwardRun, targets: ForwardChat[]) => {
  if (!targets.length) return;
  const { source, requestIds, signalOf, onState } = run;
  const deps = withSharedDownloads(run.deps);
  targets.forEach((target) => onState(target.id, { status: 'sending', progress: 0 }));
  let payload: ForwardPayload;
  try {
    payload = await forwardPayload(source, deps);
  } catch (caught) {
    targets.forEach((target) => onState(target.id, { status: 'failed', reason: failureOf(caught) }));
    return;
  }
  for (const target of targets) {
    try {
      await forwardByApp(deps, source, target, payload, {
        requestId: requestIds.of(source.message.id, target.id),
        signal: signalOf(target.id), onProgress: (progress) => onState(target.id, { status: 'sending', progress: Math.min(99, Math.round(progress)) }),
      });
      requestIds.sent(source.message.id, target.id);
      onState(target.id, { status: 'done' });
    } catch (caught) {
      onState(target.id, { status: 'failed', reason: failureOf(caught) });
    }
  }
};

export const forwardToTargets = async (run: ForwardRun) => {
  const server = run.targets.filter((target) => !needsApp(run.source, target));
  const app = run.targets.filter((target) => needsApp(run.source, target));
  await Promise.all([viaServer(run, server), viaApp(run, app)]);
};
