import { useCallback, useRef, useState } from 'react';
import type { EntityId } from '@/shared/api/entityId';
import { forwardRequestIds, needsApp, type ForwardChat, type ForwardSource } from './appForward';
import { appForwardDeps } from './appForwardDeps';
import { forwardToTargets, type FailureReason, type ForwardRun, type TargetState } from './forwardTargets';

export interface FailedTarget {
  id: EntityId;
  reason: FailureReason;
}

export const useAppForward = (source: ForwardSource | null | undefined, serverForward: ForwardRun['serverForward']) => {
  const [states, setStates] = useState<Record<string, TargetState>>({});
  const [running, setRunning] = useState(false);
  const [appIds, setAppIds] = useState<ReadonlySet<string>>(new Set());
  const controllers = useRef(new Map<string, AbortController>());
  const requestIds = useRef(forwardRequestIds());

  const run = useCallback(async (targets: ForwardChat[]): Promise<FailedTarget[]> => {
    if (!source) return [];
    const final = new Map<string, TargetState>();
    controllers.current = new Map(targets.filter((target) => needsApp(source, target))
      .map((target) => [String(target.id), new AbortController()]));
    setStates({});
    setAppIds(new Set(controllers.current.keys()));
    setRunning(true);
    try {
      await forwardToTargets({
        source, targets, deps: appForwardDeps(), requestIds: requestIds.current, serverForward,
        signalOf: (id) => controllers.current.get(String(id))?.signal,
        onState: (id, state) => {
          final.set(String(id), state);
          setStates((current) => ({ ...current, [String(id)]: state }));
        },
      });
    } finally {
      setRunning(false);
      controllers.current = new Map();
    }
    return targets.flatMap((target) => {
      const state = final.get(String(target.id));
      return state?.status === 'failed' ? [{ id: target.id, reason: state.reason }] : [];
    });
  }, [serverForward, source]);

  const cancel = useCallback((id: EntityId) => controllers.current.get(String(id))?.abort(), []);
  const cancellable = (id: EntityId) => appIds.has(String(id));
  const reset = useCallback(() => setStates({}), []);

  return { states, running, run, cancel, cancellable, reset };
};
