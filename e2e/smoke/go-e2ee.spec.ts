import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  acceptChatRequestIfPresent, closeProfile, confirmRecoveryReceipt, createEnglishContext, createSmokeUser, openChatFromList, openPreviewChat, openProfile,
  openSecuritySetting, pageAccessToken, registerUser, sendMessage, waitForLoginPage, waitForMessenger, type SmokeUser,
} from './helpers';

const serverName = process.env.E2E_E2EE_SERVER_NAME ?? 'messenger-dev';
const sessionCap = Number(process.env.E2E_SESSION_LIMIT ?? 0);

type SignedKeys = { keys: Record<string, string>; signatures?: Record<string, Record<string, string>> };
type KeysQuery = {
  device_keys: Record<string, Record<string, SignedKeys>>;
  master_keys: Record<string, SignedKeys>;
  self_signing_keys: Record<string, SignedKeys>;
  user_signing_keys: Record<string, SignedKeys>;
};

const callApi = async <T,>(page: Page, path: string, method = 'GET', body?: unknown) => {
  const token = await pageAccessToken(page);
  const result = await page.evaluate(async ({ url, token, method, body }) => {
    const response = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) as unknown };
  }, { url: `${process.env.E2E_API_URL}${path}`, token, method, body });
  expect(result.status, `${method} ${path}`).toBe(200);
  return result.body as T;
};

const matrixId = async (page: Page) => `@${(await callApi<{ id: string | number }>(page, '/me')).id}:${serverName}`;

const queryKeys = (page: Page, userId: string) => callApi<KeysQuery>(page, '/e2ee/keys/query', 'POST', { device_keys: { [userId]: [] } });

const turnOnHistoryProtection = async (page: Page, user: SmokeUser) => {
  await openProfile(page);
  await openSecuritySetting(page, 'Recovery', 'History protection');
  await page.getByRole('button', { name: 'Turn on history protection', exact: true }).click({ timeout: 30_000 });
  await confirmRecoveryReceipt(page);
  await page.getByLabel('Current password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Turn on', exact: true }).click();
  await expect(page.getByText('History protection is on.', { exact: true })).toBeVisible({ timeout: 30_000 });
  await closeProfile(page);
};

type ReportLog = Window & { reportBodies?: string[] };

const recordReports = () => {
  const original = window.fetch;
  const log = window as ReportLog;
  log.reportBodies = [];
  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (request.method === 'POST' && /\/report$/.test(new URL(request.url).pathname)) log.reportBodies?.push(await request.clone().text());
    return original(request);
  };
};

const signedUp = async (browser: Browser, label: string) => {
  const context = await createEnglishContext(browser);
  await context.addInitScript(recordReports);
  const page = await context.newPage();
  const user = createSmokeUser(label);
  await registerUser(page, user);
  return { context, page, user };
};

const keyId = (key: SignedKeys) => Object.keys(key.keys)[0];

const signIn = async (page: Page, user: SmokeUser) => {
  await waitForLoginPage(page);
  await page.getByLabel('Username').fill(user.username);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
};

test.describe('E2EE milestone 1 on a backend with E2EE on', () => {
  test.skip(process.env.E2E_E2EE !== '1', 'Needs a backend with E2EE on; see e2e/smoke/README.md');

  test('two users finish history protection and each sees the other\'s cross-signed device', async ({ browser }) => {
    test.setTimeout(120_000);
    const anna = await signedUp(browser, 'e2ee_anna');
    const ben = await signedUp(browser, 'e2ee_ben');
    try {
      await turnOnHistoryProtection(anna.page, anna.user);
      await turnOnHistoryProtection(ben.page, ben.user);
      const annaId = await matrixId(anna.page);
      const benId = await matrixId(ben.page);
      expect((await queryKeys(anna.page, benId)).device_keys[benId]).toEqual({});

      await openPreviewChat(anna.page, ben.user.username);
      await sendMessage(anna.page, `E2EE smoke ${Date.now().toString(36)}`);
      await expect.poll(async () => Object.keys((await queryKeys(anna.page, benId)).device_keys[benId] ?? {}).length).toBe(1);

      for (const [viewer, owner, ownerId] of [[anna.page, ben.page, benId], [ben.page, anna.page, annaId]] as const) {
        const seen = await queryKeys(viewer, ownerId);
        const own = await queryKeys(owner, ownerId);
        const devices = Object.values(seen.device_keys[ownerId] ?? {});
        expect(devices).toHaveLength(1);
        expect(Object.keys(devices[0].keys).map((id) => id.split(':')[0]).sort()).toEqual(['curve25519', 'ed25519']);
        expect(seen.device_keys[ownerId]).toEqual(own.device_keys[ownerId]);
        expect(seen.master_keys[ownerId]).toEqual(own.master_keys[ownerId]);
        const selfSigning = seen.self_signing_keys[ownerId];
        expect(selfSigning.signatures?.[ownerId]?.[keyId(seen.master_keys[ownerId])]).toBeTruthy();
        expect(devices[0].signatures?.[ownerId]?.[keyId(selfSigning)]).toBeTruthy();
        expect(seen.user_signing_keys[ownerId]).toBeUndefined();
        expect(own.user_signing_keys[ownerId]).toBeDefined();
      }
    } finally {
      await anna.context.close();
      await ben.context.close();
    }
  });

  test('a direct chat switches to encryption, and both users read, edit and reload its text', async ({ browser }) => {
    test.setTimeout(180_000);
    const anna = await signedUp(browser, 'e2ee_anna');
    const ben = await signedUp(browser, 'e2ee_ben');
    try {
      await turnOnHistoryProtection(anna.page, anna.user);
      await turnOnHistoryProtection(ben.page, ben.user);
      await openPreviewChat(anna.page, ben.user.username);
      await sendMessage(anna.page, 'hello before the switch');
      await expect(anna.page.getByTestId('system-message').filter({ hasText: 'Messages below are end-to-end encrypted' })).toBeVisible({ timeout: 30_000 });

      const secret = `secret ${Date.now().toString(36)}`;
      await sendMessage(anna.page, secret);
      if (!await acceptChatRequestIfPresent(ben.page, anna.user.username)) await openChatFromList(ben.page, anna.user.username);
      await expect(ben.page.locator('[data-message-id]').filter({ hasText: secret })).toBeVisible({ timeout: 30_000 });

      const chats = await callApi<{ items: { id: string; encrypted_since?: string | null }[] }>(ben.page, '/chats');
      const chat = chats.items.find((item) => item.encrypted_since);
      expect(chat).toBeDefined();
      const history = await callApi<{ items: { content: string | null; encrypted?: { ciphertext: string } }[] }>(ben.page, `/chats/${chat!.id}/messages`);
      expect(JSON.stringify(history)).not.toContain(secret);
      expect(history.items.some((item) => item.encrypted?.ciphertext && item.content === null)).toBe(true);

      await sendMessage(ben.page, `${secret} back`);
      await expect(anna.page.locator('[data-message-id]').filter({ hasText: `${secret} back` })).toBeVisible({ timeout: 30_000 });
      await ben.page.reload();
      await waitForMessenger(ben.page);
      await openChatFromList(ben.page, anna.user.username);
      await expect(ben.page.locator('[data-message-id]').filter({ hasText: secret }).first()).toBeVisible({ timeout: 30_000 });

      const own = anna.page.locator('[data-message-id]').filter({ hasText: secret }).first();
      await own.click({ button: 'right' });
      await anna.page.getByRole('button', { name: 'Edit', exact: true }).click();
      await anna.page.getByTestId('message-input-field').fill(`${secret} edited`);
      await anna.page.getByTestId('message-input-field').press('Enter');
      await expect(ben.page.locator('[data-message-id]').filter({ hasText: `${secret} edited` })).toBeVisible({ timeout: 30_000 });

      await anna.page.locator('[data-message-id]').filter({ hasText: 'hello before the switch' }).click({ button: 'right' });
      await expect(anna.page.getByRole('button', { name: 'Reply', exact: true })).toBeVisible();
      await expect(anna.page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);

      await ben.page.locator('[data-message-id]').filter({ hasText: `${secret} edited` }).click({ button: 'right' });
      await ben.page.getByRole('button', { name: 'Report', exact: true }).click();
      await ben.page.getByText('Spam', { exact: true }).click();
      const report = ben.page.waitForResponse((response) => /\/messages\/[^/]+\/report$/.test(response.url()) && response.request().method() === 'POST');
      await ben.page.getByRole('button', { name: 'Send report', exact: true }).click();
      const answer = await report;
      expect(answer.status(), JSON.stringify(await answer.json().catch(() => null))).toBeLessThan(300);
      const bodies = await ben.page.evaluate(() => (window as ReportLog).reportBodies ?? []);
      expect(bodies).toHaveLength(1);
      const franked = (JSON.parse(bodies[0]) as { franked?: { text: string }[] }).franked ?? [];
      expect(franked.map((entry) => entry.text).sort()).toEqual([`${secret} back`, `${secret} edited`]);
      await expect(ben.page.getByText('Report sent. Thank you.')).toBeVisible();
    } finally {
      await anna.context.close();
      await ben.context.close();
    }
  });

  test('a sign-in over the session limit signs out the chosen session and then finishes', async ({ browser }) => {
    test.skip(sessionCap < 1, 'Set E2E_SESSION_LIMIT to the backend AUTH_MAX_SESSIONS');
    test.setTimeout(120_000);
    const first = await signedUp(browser, 'cap');
    const contexts = [first.context];
    try {
      for (let index = 1; index < sessionCap; index += 1) {
        const context = await createEnglishContext(browser);
        contexts.push(context);
        const page = await context.newPage();
        await page.goto('/login');
        await signIn(page, first.user);
        await waitForMessenger(page);
      }
      const context = await createEnglishContext(browser);
      contexts.push(context);
      const page = await context.newPage();
      await page.goto('/login');
      const refused = page.waitForResponse((response) => response.url().endsWith('/auth/login') && response.request().method() === 'POST');
      await signIn(page, first.user);
      const answer = await refused;
      expect(answer.status()).toBe(409);
      expect((await answer.json() as { code?: string }).code).toBe('session_limit_reached');

      const dialog = page.getByRole('dialog', { name: 'Sign out one session to continue' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(`You're signed in on ${sessionCap} devices`)).toBeVisible();
      const sessions = dialog.getByRole('radio');
      await expect(sessions).toHaveCount(sessionCap);
      await sessions.first().check();
      await dialog.getByRole('button', { name: 'Sign out and continue', exact: true }).click();

      await waitForMessenger(page);
      await expect(dialog).not.toBeVisible();
      const listed = await callApi<{ items?: unknown[]; sessions?: unknown[] }>(page, '/me/sessions');
      expect(listed.items ?? listed.sessions).toHaveLength(sessionCap);
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  });
});
