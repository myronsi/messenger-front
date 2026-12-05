import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn();
vi.mock('./client', () => ({ publicApiClient: { POST: (...args: unknown[]) => post(...args) } }));

const { ApiProblem } = await import('./problem');
const { readSessionLimit, resolveSessionLimit, SessionLimitReached } = await import('./sessionLimit');

const session = {
  id: '6b1c7f4e-2f0a-4b8e-9d3c-1a2b3c4d5e6f', device: 'Firefox on Windows', created_at: '2026-12-01T10:00:00Z',
  last_used_at: '2026-12-04T10:00:00Z', is_current: false, location: null,
};
const problem = { status: 409, code: 'session_limit_reached', pending_login: 'pending-1', expires_in: 300, sessions: [session] };

describe('session limit', () => {
  beforeEach(() => post.mockReset());

  it('reads the pending sign-in from every error shape the sign-in paths throw', () => {
    const expected = { pendingLogin: 'pending-1', expiresAt: 1_000 + 300_000, sessions: [session] };
    expect(readSessionLimit({ status: 409, data: problem }, 1_000)).toEqual(expected);
    expect(readSessionLimit(new ApiProblem(409, problem), 1_000)).toEqual(expected);
    expect(readSessionLimit(new SessionLimitReached(expected))).toBe(expected);
  });

  it('ignores other conflicts and a limit answer without a pending sign-in', () => {
    expect(readSessionLimit({ status: 409, data: { code: 'conflict' } })).toBeNull();
    expect(readSessionLimit({ status: 409, data: { code: 'session_limit_reached' } })).toBeNull();
    expect(readSessionLimit(new Error('offline'))).toBeNull();
  });

  it('signs out the chosen session and returns the sign-in result', async () => {
    post.mockResolvedValue({ data: { access_token: 'token' }, response: new Response(null, { status: 200 }) });
    await expect(resolveSessionLimit('pending-1', session.id)).resolves.toEqual({ access_token: 'token' });
    expect(post).toHaveBeenCalledWith('/auth/session-limit/resolve', { body: { pending_login: 'pending-1', revoke_session_id: session.id } });
  });

  it('throws the problem when the pending sign-in is gone', async () => {
    post.mockResolvedValue({ error: { status: 404, code: 'not_found' }, response: new Response(null, { status: 404 }) });
    await expect(resolveSessionLimit('pending-1', session.id)).rejects.toMatchObject({ status: 404 });
  });
});
