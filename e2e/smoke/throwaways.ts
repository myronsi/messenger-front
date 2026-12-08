import { expect, request, test as base, type APIRequestContext, type Browser } from '@playwright/test';
import { callApiStatus, registerByApi, signedUp, signedUpWithoutProtection, type Person } from './e2ee';
import { createSmokeUser, smokeUserNamed, type SmokeUser } from './helpers';

type Account = { user: SmokeUser; person?: Person };
type SignUp = (label: string) => Promise<Person>;
export type Throwaways = { signedUp: SignUp; signedUpWithoutProtection: SignUp; apiSession: (label: string) => Promise<string> };
export type SweepResult = { username: string; result: string };

export const SWEEP_AFTER_MS = 2 * 60 * 60 * 1000;
const SMOKE_ACCOUNT = /^smoke_e2ee_[a-z]+_([0-9a-z]{8})[0-9a-f]{4}$/;
const DONE = /^(deleted|absent)$/;
const apiUrl = (path: string) => `${process.env.E2E_API_URL}${path}`;

const signInFor = async (http: APIRequestContext, user: SmokeUser) => {
  let answer = await http.post(apiUrl('/auth/login'), { data: { username: user.username, password: user.password } });
  if (answer.status() === 409) {
    const limit = await answer.json() as { pending_login: string; sessions: { id: string }[] };
    answer = await http.post(apiUrl('/auth/session-limit/resolve'), { data: { pending_login: limit.pending_login, revoke_session_id: limit.sessions[0].id } });
  }
  return answer.ok() ? (await answer.json() as { access_token: string }).access_token : answer.status();
};

export const deleteByPassword = async (user: SmokeUser) => {
  const http = await request.newContext();
  try {
    const token = await signInFor(http, user);
    if (token === 401) return 'absent';
    if (typeof token === 'number') return `sign-in answered ${token}`;
    const answer = await http.delete(apiUrl('/me'), { headers: { Authorization: `Bearer ${token}` }, data: { password: user.password } });
    return answer.status() === 204 ? 'deleted' : `DELETE /me answered ${answer.status()}`;
  } finally {
    await http.dispose();
  }
};

const deleteAccount = async ({ user, person }: Account) => {
  if (person && !person.page.isClosed()) {
    const answer = await callApiStatus(person.page, '/me', 'DELETE', { password: user.password }).catch(() => null);
    if (answer && answer.status < 300) return 'deleted';
  }
  return deleteByPassword(user);
};

const findOldSmokeAccounts = async (token: string, cutoff: number) => {
  const http = await request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  const found: SmokeUser[] = [];
  try {
    let cursor: string | null = null;
    do {
      const query = new URLSearchParams({ q: 'smoke_e2ee_', limit: '100', ...(cursor ? { after: cursor } : {}) });
      const answer = await http.get(apiUrl(`/users?${query}`));
      expect(answer.status(), 'GET /users?q=smoke_e2ee_').toBe(200);
      const page = await answer.json() as { items: { username: string }[]; next_cursor: string | null };
      for (const { username } of page.items) {
        const created = SMOKE_ACCOUNT.exec(username)?.[1];
        if (created && parseInt(created, 36) < cutoff) found.push(smokeUserNamed(username));
      }
      cursor = page.next_cursor;
    } while (cursor);
  } finally {
    await http.dispose();
  }
  return found;
};

export const sweepSmokeAccounts = async (token: string, cutoff: number) => {
  const results: SweepResult[] = [];
  for (const user of await findOldSmokeAccounts(token, cutoff)) {
    const result = await deleteByPassword(user);
    results.push({ username: user.username, result });
    if (result.endsWith(' 429')) break;
  }
  return results;
};

const throwawaysFor = (browser: Browser, accounts: Account[]): Throwaways => {
  const tracked = (create: (browser: Browser, user: SmokeUser) => Promise<Person>): SignUp => async (label) => {
    const account: Account = { user: createSmokeUser(label) };
    accounts.push(account);
    account.person = await create(browser, account.user);
    return account.person;
  };
  return {
    signedUp: tracked(signedUp),
    signedUpWithoutProtection: tracked(signedUpWithoutProtection),
    apiSession: async (label) => {
      const account: Account = { user: createSmokeUser(label) };
      accounts.push(account);
      return registerByApi(account.user);
    },
  };
};

export const test = base.extend<{ throwaways: Throwaways }>({
  throwaways: [async ({ browser }, use) => {
    const before = new Set(browser.contexts());
    const accounts: Account[] = [];
    await use(throwawaysFor(browser, accounts));
    for (const account of accounts) expect.soft(await deleteAccount(account), `deleting ${account.user.username}`).toMatch(DONE);
    for (const context of browser.contexts().filter((context) => !before.has(context))) await context.close().catch(() => undefined);
  }, { timeout: 120_000 }],
});
