import { expect, request, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import {
  acceptChatRequestIfPresent, closeProfile, confirmRecoveryReceipt, createEnglishContext, openChatFromList, openPreviewChat,
  openProfile, openSecuritySetting, pageAccessToken, registerUser, sendMessage, submitLogin, waitForLoginPage, waitForMessenger, type SmokeUser,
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
  expect(result.status, `${method} ${path}`).toBeGreaterThanOrEqual(200);
  expect(result.status, `${method} ${path}`).toBeLessThan(300);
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

export const encryptionLine = (page: Page) => page.getByTestId('system-message').filter({ hasText: /end-to-end encrypted\./ });
export const encryptionStartNotice = (page: Page) => page.locator('[data-encryption-line="start"]');
export const switchLine = (page: Page) => page.locator('[data-encryption-line="older"]');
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

const PROTECTED = 'History protected. Your keys are backed up and locked with your recovery key.';
const ACCEPTED_TERMS = '2026-11-19';

export const turnOnHistoryProtection = async (page: Page, user: SmokeUser) => {
  await openProfile(page);
  await openSecuritySetting(page, 'Recovery', 'History protection');
  const turnOn = page.getByRole('button', { name: 'Turn on history protection', exact: true });
  const protectedAtSignUp = page.getByText(PROTECTED, { exact: true });
  await expect(turnOn.or(protectedAtSignUp).first()).toBeVisible({ timeout: 30_000 });
  if (await turnOn.isVisible()) {
    await turnOn.click();
    await confirmRecoveryReceipt(page);
    await page.getByLabel('Current password', { exact: true }).fill(user.password);
    await page.getByRole('button', { name: 'Turn on', exact: true }).click();
    await expect(page.getByText('History protection is on.', { exact: true })).toBeVisible({ timeout: 30_000 });
  }
  await closeProfile(page);
};

export const signedUp = async (browser: Browser, user: SmokeUser) => {
  const context = await createEnglishContext(browser);
  const page = await context.newPage();
  await registerUser(page, user);
  return { context, page, user };
};

const register = async (api: APIRequestContext, user: SmokeUser) => {
  const response = await api.post(`${process.env.E2E_API_URL}/auth/register`, {
    data: { username: user.username, display_name: user.displayName, password: user.password, terms_version: ACCEPTED_TERMS, age_confirmed: true },
  });
  expect(response.ok(), `Registration returned HTTP ${response.status()}`).toBe(true);
  return (await response.json() as { access_token: string }).access_token;
};

export const registerByApi = async (user: SmokeUser) => {
  const api = await request.newContext();
  try {
    return await register(api, user);
  } finally {
    await api.dispose();
  }
};

const putOffProtection = async (page: Page) => {
  const prompt = page.getByTestId('protect-messages-dialog');
  await expect(prompt, 'the "Protect your messages" prompt of an account without history protection').toBeVisible({ timeout: 30_000 });
  await prompt.getByRole('button', { name: 'Later', exact: true }).click();
  await expect(prompt).toHaveCount(0);
};

export const signedUpWithoutProtection = async (browser: Browser, user: SmokeUser) => {
  const api = await request.newContext();
  try {
    const token = await register(api, user);
    const signedOut = await api.post(`${process.env.E2E_API_URL}/auth/logout`, { headers: { Authorization: `Bearer ${token}` } });
    expect(signedOut.ok(), `Signing out the registration session returned HTTP ${signedOut.status()}`).toBe(true);
  } finally {
    await api.dispose();
  }
  const context = await createEnglishContext(browser);
  const page = await context.newPage();
  await submitLogin(page, user);
  await putOffProtection(page);
  await waitForMessenger(page);
  return { context, page, user };
};

export const signIn = async (page: Page, user: SmokeUser) => {
  await waitForLoginPage(page);
  await page.getByLabel('Username').fill(user.username);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
};

export type Person = Awaited<ReturnType<typeof signedUp>>;

export const encryptedChatId = async (page: Page) => {
  const chats = await callApi<{ items: { id: string; encrypted_since?: string | null }[] }>(page, '/chats');
  const chat = chats.items.find((item) => item.encrypted_since);
  expect(chat, 'chat with encrypted_since').toBeDefined();
  return chat!.id;
};

const openFromAnna = async (anna: Person, ben: Person, opener: string) => {
  await openPreviewChat(anna.page, ben.user.username);
  await sendMessage(anna.page, opener);
  if (!await acceptChatRequestIfPresent(ben.page, anna.user.username)) await openChatFromList(ben.page, anna.user.username);
  await expect(bubble(ben.page, opener)).toBeVisible({ timeout: 30_000 });
};

export const switchedChat = async (anna: Person, ben: Person, opener: string) => {
  await turnOnHistoryProtection(anna.page, anna.user);
  await openFromAnna(anna, ben, opener);
  await turnOnHistoryProtection(ben.page, ben.user);
  await reopenChat(ben.page, anna.user.username);
  await expect(encryptionLine(ben.page)).toBeVisible({ timeout: 30_000 });
  await reopenChat(anna.page, ben.user.username);
  await expect(encryptionLine(anna.page)).toBeVisible({ timeout: 30_000 });
  return encryptedChatId(ben.page);
};

export const newEncryptedChat = async (anna: Person, ben: Person, opener: string) => {
  await openFromAnna(anna, ben, opener);
  const chatId = await encryptedChatId(ben.page);
  const history = await callApi<{ items: HistoryItem[] }>(ben.page, `/chats/${chatId}/messages`);
  expect(JSON.stringify(history), 'plaintext on the server').not.toContain(opener);
  expect(history.items.map((item) => item.type), 'a new encrypted chat has no encryption_enabled line').toEqual(['text']);
  expect(history.items[0].encrypted?.ciphertext).toBeTruthy();
  for (const page of [anna.page, ben.page]) {
    await expect(encryptionStartNotice(page)).toBeVisible({ timeout: 30_000 });
    await expect(switchLine(page)).toHaveCount(0);
  }
  return chatId;
};


export type FrankedEntry = { message_id: string; text?: string; content?: Record<string, unknown>; franking_key: string };

const REPORT_URL = /\/messages\/[^/]+\/report$/;

export const reportAsSpam = async (page: Page, text: string) => {
  await bubble(page, text).click({ button: 'right' });
  await page.getByRole('button', { name: 'Report', exact: true }).click();
  await page.locator('label').filter({ has: page.getByRole('radio', { name: 'Spam' }) }).click();
  const sent: { body?: { franked?: FrankedEntry[] } } = {};
  await page.route(REPORT_URL, async (route) => {
    if (route.request().method() === 'POST') sent.body = route.request().postDataJSON();
    await route.continue();
  });
  const answer = page.waitForResponse((response) => REPORT_URL.test(response.url()) && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Send report', exact: true }).click();
  const response = await answer;
  return { status: response.status(), answer: await response.json().catch(() => null) as unknown, franked: sent.body?.franked ?? [] };
};

export type PickedFile = { name: string; mimeType: string; buffer: Buffer };

export const expectAttachShown = async (page: Page) => {
  await expect(page.getByRole('button', { name: 'Attach file', exact: true }), 'attach button in the encrypted chat').toBeVisible({ timeout: 15_000 });
};

export const attachAndSend = async (page: Page, files: PickedFile[], caption: string) => {
  await page.getByTestId('message-file-input').setInputFiles(files);
  await typeAndSend(page, caption);
  await expect(bubble(page, caption)).toBeVisible({ timeout: 60_000 });
  await expect(bubble(page, caption).getByTestId('file-transfer-status')).toHaveCount(0, { timeout: 60_000 });
  await expect(bubble(page, caption), 'the sent message is stored, not the local copy').toHaveAttribute('data-message-id', /^[1-9]\d*$/, { timeout: 60_000 });
};

export const drawPngs = async (page: Page, run: string, count: number): Promise<PickedFile[]> => {
  const pngs = await page.evaluate((count) => Array.from({ length: count }, (_, index) => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext('2d')!;
    context.fillStyle = `hsl(${(index * 97) % 360} 70% 50%)`;
    context.fillRect(0, 0, 640, 480);
    for (let dot = 0; dot < 300; dot += 1) {
      context.fillStyle = `hsl(${Math.random() * 360} 80% 60%)`;
      context.fillRect(Math.random() * 640, Math.random() * 480, 16, 16);
    }
    return canvas.toDataURL('image/png').split(',')[1];
  }), count);
  return pngs.map((data, index) => ({ name: `m3-photo-${run}-${index}.png`, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }));
};
