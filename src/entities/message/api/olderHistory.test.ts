import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveOfflineKeys } from '@/shared/offline/cipher';
import { memoryBackend } from '@/shared/offline/memoryBackend';
import { createOfflineDb, type OfflineDb } from '@/shared/offline/offlineDb';
import type { Message } from '../model/types';
import type { OlderHistoryState } from './olderHistory';

const state = vi.hoisted(() => ({ db: null as OfflineDb | null }));
vi.mock('@/shared/offline', () => ({ getOfflineDb: async () => state.db, capBytes: () => null, getStorageCap: () => 'none' }));

const { cancelOlderHistory, loadOlderHistoryState, startOlderHistory, useOlderHistory } = await import('./olderHistory');
const { renderHook } = await import('@testing-library/react');
const { useEffect } = await import('react');

const message = (id: number): Message => ({
  id: String(id), content: `note ${id}`, sender: 'Ann', sender_id: '7', timestamp: '2026-12-01T10:00:00Z', type: 'message', read_by: [],
});

const server = (total: number, gate?: (beforeId: string) => Promise<void>) => {
  const calls: string[] = [];
  const loadPage = vi.fn(async (_chatId: string, beforeId: string, signal: AbortSignal) => {
    calls.push(beforeId);
    await gate?.(beforeId);
    if (signal.aborted) throw new DOMException('aborted', 'AbortError');
    const end = Number(beforeId) - 1;
    const start = Math.max(1, end - 99);
    const history = Array.from({ length: end - start + 1 }, (_, index) => message(start + index));
    return { history, nextBefore: start > 1 ? String(start) : null };
  });
  return { calls, deps: { loadPage, decrypt: vi.fn(async () => undefined), capBytes: () => null as number | null } };
};

type Wait = { check: (state: OlderHistoryState) => boolean; resolve: () => void };

const statusOf = (chatId: string) => {
  const waits = new Set<Wait>();
  const { result } = renderHook(() => {
    const state = useOlderHistory(chatId);
    useEffect(() => {
      waits.forEach((wait) => {
        if (!wait.check(state)) return;
        waits.delete(wait);
        wait.resolve();
      });
    }, [state]);
    return state;
  });
  const reach = (check: Wait['check']) => (check(result.current) ? Promise.resolve() : new Promise<void>((resolve) => { waits.add({ check, resolve }); }));
  return { get current() { return result.current; }, reach };
};

const reached = () => {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
};

beforeEach(async () => {
  state.db = createOfflineDb(memoryBackend(), await deriveOfflineKeys('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8'));
});

describe('search older messages', () => {
  it('loads every older page, decrypts and stores it, and counts the progress', async () => {
    await state.db!.storeMessages('1', [message(201), message(202)]);
    const { calls, deps } = server(250);
    const status = statusOf('1');
    startOlderHistory('1', deps);
    await status.reach((state) => state.status === 'done');
    expect(status.current).toEqual({ status: 'done', loaded: 200 });
    expect(calls).toEqual(['201', '101']);
    expect(deps.decrypt).toHaveBeenCalledTimes(200);
    expect(await state.db!.oldestId('1')).toBe('1');
    expect((await state.db!.search<Message>('note', '1', 1000)).length).toBe(202);
  });

  it('stops on cancel and resumes where it stopped', async () => {
    await state.db!.storeMessages('2', [message(301)]);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const secondPage = reached();
    const { calls, deps } = server(300, (beforeId) => {
      if (beforeId !== '201') return Promise.resolve();
      secondPage.resolve();
      return held;
    });
    const status = statusOf('2');
    startOlderHistory('2', deps);
    await secondPage.promise;
    expect(calls).toEqual(['301', '201']);
    expect(status.current).toEqual({ status: 'running', loaded: 100 });
    cancelOlderHistory('2');
    release();
    await status.reach((state) => state.status === 'paused');
    expect(status.current).toEqual({ status: 'paused', loaded: 100 });

    await loadOlderHistoryState('2');
    expect(status.current).toEqual({ status: 'paused', loaded: 100 });
    startOlderHistory('2', server(300).deps);
    await status.reach((state) => state.status === 'done');
    expect(status.current).toEqual({ status: 'done', loaded: 300 });
    expect(await state.db!.oldestId('2')).toBe('1');
  });

  it('stops at the storage cap with its own state', async () => {
    await state.db!.storeMessages('3', [message(101)]);
    const { deps } = server(100);
    const status = statusOf('3');
    startOlderHistory('3', { ...deps, capBytes: () => 1 });
    await status.reach((state) => state.status === 'capped');
    expect(deps.loadPage).not.toHaveBeenCalled();
  });

  it('remembers a finished chat and starts over when its stored history changed', async () => {
    await state.db!.storeMessages('4', [message(51)]);
    const status = statusOf('4');
    startOlderHistory('4', server(51).deps);
    await status.reach((state) => state.status === 'done');
    await loadOlderHistoryState('4');
    expect(status.current).toEqual({ status: 'done', loaded: 50 });
    await state.db!.dropChat('4');
    await state.db!.storeMessages('4', [message(51)]);
    await loadOlderHistoryState('4');
    expect(status.current).toEqual({ status: 'idle', loaded: 0 });
  });

  it('reports a failed page', async () => {
    await state.db!.storeMessages('5', [message(10)]);
    const { deps } = server(10);
    deps.loadPage.mockRejectedValueOnce(new Error('offline'));
    const status = statusOf('5');
    startOlderHistory('5', deps);
    await status.reach((state) => state.status === 'failed');
  });
});
