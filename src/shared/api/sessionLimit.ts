import type { components } from './generated/schema';
import { publicApiClient } from './client';
import { ApiProblem } from './problem';

export type LimitedSession = components['schemas']['Session'];

export interface SessionLimit {
  pendingLogin: string;
  expiresAt: number;
  sessions: LimitedSession[];
}

export class SessionLimitReached extends Error {
  constructor(readonly limit: SessionLimit) { super('Too many active sessions.'); }
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const problemOf = (error: unknown, depth = 0): Record<string, unknown> | null => {
  if (!record(error) || depth > 3) return null;
  if (error.code === 'session_limit_reached') return error;
  return problemOf(error.problem, depth + 1) ?? problemOf(error.data, depth + 1) ?? problemOf(error.error, depth + 1);
};

export const readSessionLimit = (error: unknown, now = Date.now()): SessionLimit | null => {
  if (error instanceof SessionLimitReached) return error.limit;
  const problem = problemOf(error);
  if (!problem || typeof problem.pending_login !== 'string' || !Array.isArray(problem.sessions)) return null;
  const seconds = typeof problem.expires_in === 'number' ? problem.expires_in : 300;
  return { pendingLogin: problem.pending_login, expiresAt: now + seconds * 1000, sessions: problem.sessions as LimitedSession[] };
};

export const resolveSessionLimit = async (pendingLogin: string, revokeSessionId: string) => {
  const result = await publicApiClient.POST('/auth/session-limit/resolve', {
    body: { pending_login: pendingLogin, revoke_session_id: revokeSessionId },
  });
  if (!result.response.ok || !result.data?.access_token) throw new ApiProblem(result.response.status, result.error);
  return result.data;
};
