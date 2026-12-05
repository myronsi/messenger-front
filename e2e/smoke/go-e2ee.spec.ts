import { expect, test, type Locator, type Page } from '@playwright/test';
import { callApi, callApiStatus, bubble, encryptionLine, notDecrypted, reopenChat, signedUp, turnOnHistoryProtection, typeAndSend, type HistoryItem } from './e2ee';
import {
  acceptChatRequestIfPresent, createEnglishContext, openChatFromList, openPreviewChat, sendMessage, waitForLoginPage, waitForMessenger, type SmokeUser,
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

const openMenuAction = async (page: Page, message: Locator, action: 'Reply' | 'Edit' | 'Delete') => {
  await message.click({ button: 'right' });
  await page.getByRole('button', { name: action, exact: true }).click();
};

const replyTo = async (page: Page, message: Locator, text: string) => {
  await openMenuAction(page, message, 'Reply');
  await expect(page.getByText(/^Reply to /)).toBeVisible();
  await typeAndSend(page, text);
  await expect(bubble(page, text).last()).toBeVisible({ timeout: 30_000 });
};

const editMessage = async (page: Page, message: Locator, text: string) => {
  await openMenuAction(page, message, 'Edit');
  await expect(page.getByTestId('message-input-field')).not.toHaveValue('');
  await typeAndSend(page, text);
};

const matrixId = async (page: Page) => `@${(await callApi<{ id: string | number }>(page, '/me')).id}:${serverName}`;

const queryKeys = (page: Page, userId: string) => callApi<KeysQuery>(page, '/e2ee/keys/query', 'POST', { device_keys: { [userId]: [] } });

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

  test('a direct chat switches to encryption; text, reply, edit and delete reach the other side and survive a reload, while the server holds only envelopes', async ({ browser }) => {
    test.setTimeout(300_000);
    const anna = await signedUp(browser, 'e2ee_anna');
    const ben = await signedUp(browser, 'e2ee_ben');
    const run = Date.now().toString(36);
    const plainBefore = `hello before the switch ${run}`;
    const first = `first ${run}`;
    const changed = `changed ${run}`;
    const reply = `reply ${run}`;
    const replyChanged = `reply changed ${run}`;
    const doomed = `doomed ${run}`;
    const refused = `plain after the switch ${run}`;
    try {
      await turnOnHistoryProtection(anna.page, anna.user);
      await turnOnHistoryProtection(ben.page, ben.user);
      await openPreviewChat(anna.page, ben.user.username);
      await sendMessage(anna.page, plainBefore);
      await expect(encryptionLine(anna.page)).toBeVisible({ timeout: 30_000 });

      await sendMessage(anna.page, first);
      if (!await acceptChatRequestIfPresent(ben.page, anna.user.username)) await openChatFromList(ben.page, anna.user.username);
      await expect(encryptionLine(ben.page)).toBeVisible({ timeout: 30_000 });
      await expect(bubble(ben.page, first)).toBeVisible({ timeout: 30_000 });
      const firstId = await bubble(ben.page, first).getAttribute('data-message-id');

      await replyTo(ben.page, bubble(ben.page, first), reply);
      await expect(bubble(anna.page, reply)).toBeVisible({ timeout: 30_000 });
      await expect(bubble(anna.page, reply)).toContainText(first);

      await editMessage(anna.page, bubble(anna.page, first).first(), changed);
      await expect(ben.page.locator(`[data-message-id="${firstId}"]`)).toContainText(changed, { timeout: 30_000 });
      await expect(ben.page.locator(`[data-message-id="${firstId}"]`)).not.toContainText(first);

      await editMessage(ben.page, bubble(ben.page, reply).last(), replyChanged);
      await expect(bubble(anna.page, replyChanged)).toBeVisible({ timeout: 30_000 });

      await sendMessage(anna.page, doomed);
      await expect(bubble(ben.page, doomed)).toBeVisible({ timeout: 30_000 });
      await openMenuAction(anna.page, bubble(anna.page, doomed), 'Delete');
      const dialog = anna.page.getByTestId('action-dialog');
      await expect(dialog).toContainText('Delete message?');
      await dialog.getByTestId('action-dialog-option').click();
      await expect(dialog.getByRole('checkbox', { name: /^(Also delete for|Delete for both)/ })).toBeChecked();
      await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(bubble(anna.page, doomed)).toHaveCount(0);
      await expect(bubble(ben.page, doomed)).toHaveCount(0, { timeout: 30_000 });

      const chats = await callApi<{ items: { id: string; encrypted_since?: string | null }[] }>(ben.page, '/chats');
      const chat = chats.items.find((item) => item.encrypted_since);
      expect(chat, 'chat with encrypted_since').toBeDefined();
      const plainSend = await callApiStatus(anna.page, `/chats/${chat!.id}/messages`, 'POST', { type: 'text', content: refused, client_temp_id: crypto.randomUUID() });
      expect(plainSend.status, 'plain send to an encrypted chat').toBe(409);
      expect(plainSend.body?.code).toBe('chat_encrypted');

      for (const viewer of [anna.page, ben.page]) {
        const history = await callApi<{ items: HistoryItem[] }>(viewer, `/chats/${chat!.id}/messages`);
        const raw = JSON.stringify(history);
        for (const text of [first, changed, reply, replyChanged, doomed, refused]) expect(raw, 'plaintext on the server').not.toContain(text);
        const texts = history.items.filter((item) => item.type === 'text');
        expect(texts.filter((item) => item.content !== null).map((item) => item.content)).toEqual([plainBefore]);
        const envelopes = texts.filter((item) => item.content === null && !item.is_deleted);
        expect(envelopes).toHaveLength(2);
        expect(envelopes.every((item) => !!item.encrypted?.ciphertext)).toBe(true);
        expect(texts.filter((item) => item.is_deleted).every((item) => !item.encrypted)).toBe(true);
      }

      await reopenChat(anna.page, ben.user.username);
      await reopenChat(ben.page, anna.user.username);
      for (const viewer of [anna.page, ben.page]) {
        await expect(encryptionLine(viewer)).toBeVisible({ timeout: 30_000 });
        await expect(bubble(viewer, changed).first()).toBeVisible({ timeout: 30_000 });
        await expect(bubble(viewer, replyChanged)).toBeVisible({ timeout: 30_000 });
        await expect(bubble(viewer, plainBefore)).toBeVisible();
        await expect(bubble(viewer, doomed)).toHaveCount(0);
        await expect(viewer.locator('[data-message-id]').filter({ hasText: notDecrypted })).toHaveCount(0);
      }

      await bubble(anna.page, plainBefore).click({ button: 'right' });
      await expect(anna.page.getByRole('button', { name: 'Reply', exact: true })).toBeVisible();
      await expect(anna.page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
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
