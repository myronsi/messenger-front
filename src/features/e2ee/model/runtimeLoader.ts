export type SessionModule = typeof import('./e2eeSession');

export const createChunkLoader = <T,>(importer: () => Promise<T>) => {
  let loading: Promise<T> | null = null;
  return () => {
    if (loading) return loading;
    const attempt = importer();
    loading = attempt;
    attempt.catch(() => { if (loading === attempt) loading = null; });
    return attempt;
  };
};

export const loadE2eeSession = createChunkLoader<SessionModule>(() => import('./e2eeSession'));
