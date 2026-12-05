import { expect, type Browser, type Page } from '@playwright/test';
import {
  acceptChatRequestIfPresent, closeProfile, confirmRecoveryReceipt, createEnglishContext, createSmokeUser, openChatFromList, openPreviewChat,
  openProfile, openSecuritySetting, pageAccessToken, registerUser, sendMessage, waitForLoginPage, waitForMessenger, type SmokeUser,
} from './helpers';

export const callApi = async <T,>(page: Page, path: string, method = 'GET', body?: unknown) => {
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

export const callApiStatus = async (page: Page, path: string, method: string, body: unknown) => {
  const token = await pageAccessToken(page);
  return page.evaluate(async ({ url, token, method, body }) => {
    const response = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) as { code?: string } | null };
  }, { url: `${process.env.E2E_API_URL}${path}`, token, method, body });
};

export const encryptionLine = (page: Page) => page.getByTestId('system-message').filter({ hasText: 'Messages below are end-to-end encrypted' });
export const bubble = (page: Page, text: string) => page.locator('[data-message-id]').filter({ hasText: text });
export const notDecrypted = /Encrypted message|Waiting for the key for this message|This message can't be decrypted|Sent from a device its owner hasn't verified/;

const COMPOSER_SETTLE_MS = 1_000;

export const typeAndSend = async (page: Page, text: string) => {
  const input = page.getByTestId('message-input-field');
  await page.waitForTimeout(COMPOSER_SETTLE_MS);
  await expect(async () => {
    await input.fill(text);
    await expect(input).toHaveValue(text, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await input.press('Enter');
};

export const reopenChat = async (page: Page, chatName: string) => {
  await page.reload();
  await waitForMessenger(page);
  await openChatFromList(page, chatName);
};

export type HistoryItem = { id: string; type: string; content: string | null; is_deleted: boolean; encrypted?: { ciphertext: string } | null };

export const turnOnHistoryProtection = async (page: Page, user: SmokeUser) => {
  await openProfile(page);
  await openSecuritySetting(page, 'Recovery', 'History protection');
  await page.getByRole('button', { name: 'Turn on history protection', exact: true }).click({ timeout: 30_000 });
  await confirmRecoveryReceipt(page);
  await page.getByLabel('Current password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Turn on', exact: true }).click();
  await expect(page.getByText('History protection is on.', { exact: true })).toBeVisible({ timeout: 30_000 });
  await closeProfile(page);
};

export const signedUp = async (browser: Browser, label: string) => {
  const context = await createEnglishContext(browser);
  const page = await context.newPage();
  const user = createSmokeUser(label);
  await registerUser(page, user);
  return { context, page, user };
};

export const signIn = async (page: Page, user: SmokeUser) => {
  await waitForLoginPage(page);
  await page.getByLabel('Username').fill(user.username);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
};

export type Person = Awaited<ReturnType<typeof signedUp>>;

export const switchedChat = async (anna: Person, ben: Person, opener: string) => {
  await turnOnHistoryProtection(anna.page, anna.user);
  await turnOnHistoryProtection(ben.page, ben.user);
  await openPreviewChat(anna.page, ben.user.username);
  await sendMessage(anna.page, opener);
  await expect(encryptionLine(anna.page)).toBeVisible({ timeout: 30_000 });
  if (!await acceptChatRequestIfPresent(ben.page, anna.user.username)) await openChatFromList(ben.page, anna.user.username);
  await expect(encryptionLine(ben.page)).toBeVisible({ timeout: 30_000 });
  const chats = await callApi<{ items: { id: string; encrypted_since?: string | null }[] }>(ben.page, '/chats');
  const chat = chats.items.find((item) => item.encrypted_since);
  expect(chat, 'chat with encrypted_since').toBeDefined();
  return chat!.id;
};

export const deleteAccounts = async (people: Person[]) => {
  for (const person of people) {
    const answer = await callApiStatus(person.page, '/me', 'DELETE', { password: person.user.password }).catch(() => null);
    expect.soft([200, 204], 'DELETE /me of a throwaway account, which the page transport reports as 200').toContain(answer?.status);
    const after = await callApiStatus(person.page, '/me', 'GET', undefined).catch(() => null);
    expect.soft(after?.status, 'GET /me after the account was deleted').not.toBe(200);
  }
};
