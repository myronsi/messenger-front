import { expect, test } from '@playwright/test';
import { bubble, callApi, callApiStatus, encryptionLine, signedUp, turnOnHistoryProtection } from './e2ee';
import { acceptChatRequestIfPresent, openChatFromList, openPreviewChat, sendMessage } from './helpers';

type Franked = { message_id: string; text: string; franking_key: string };

test.describe('E2EE franked reports on a backend with E2EE on', () => {
  test.skip(process.env.E2E_E2EE !== '1', 'Needs a backend with E2EE on; see e2e/smoke/README.md');

  test('reporting an encrypted message sends the text the reporter decrypted, and the server refuses changed text', async ({ browser }) => {
    test.setTimeout(240_000);
    const anna = await signedUp(browser, 'e2ee_anna');
    const ben = await signedUp(browser, 'e2ee_ben');
    const run = Date.now().toString(36);
    const texts = [`before ${run}`, `reported ${run}`, `after ${run}`];
    try {
      await turnOnHistoryProtection(anna.page, anna.user);
      await turnOnHistoryProtection(ben.page, ben.user);
      await openPreviewChat(anna.page, ben.user.username);
      await sendMessage(anna.page, `plain ${run}`);
      await expect(encryptionLine(anna.page)).toBeVisible({ timeout: 30_000 });
      for (const text of texts) await sendMessage(anna.page, text);

      if (!await acceptChatRequestIfPresent(ben.page, anna.user.username)) await openChatFromList(ben.page, anna.user.username);
      for (const text of texts) await expect(bubble(ben.page, text)).toBeVisible({ timeout: 30_000 });
      const reportedId = await bubble(ben.page, texts[1]).getAttribute('data-message-id');

      await bubble(ben.page, texts[1]).click({ button: 'right' });
      await ben.page.getByRole('button', { name: 'Report', exact: true }).click();
      await ben.page.locator('label').filter({ has: ben.page.getByRole('radio', { name: 'Spam' }) }).click();
      const sent: { body?: { franked?: Franked[] } } = {};
      await ben.page.route(/\/messages\/[^/]+\/report$/, async (route) => {
        if (route.request().method() === 'POST') sent.body = route.request().postDataJSON();
        await route.continue();
      });
      const answer = ben.page.waitForResponse((response) => /\/messages\/[^/]+\/report$/.test(response.url()) && response.request().method() === 'POST');
      await ben.page.getByRole('button', { name: 'Send report', exact: true }).click();
      const response = await answer;
      expect(response.status(), JSON.stringify(await response.json().catch(() => null))).toBeLessThan(300);
      await expect(ben.page.getByText('Report sent. Thank you.')).toBeVisible();

      expect(sent.body, 'report body').toBeDefined();
      const franked = sent.body?.franked ?? [];
      expect(franked.map((entry) => entry.text).sort()).toEqual([...texts].sort());
      expect(franked.find((entry) => entry.message_id === reportedId)?.text).toBe(texts[1]);

      const chats = await callApi<{ items: { id: string; encrypted_since?: string | null }[] }>(ben.page, '/chats');
      const chat = chats.items.find((item) => item.encrypted_since);
      expect(chat, 'chat with encrypted_since').toBeDefined();
      const tampered = franked.map((entry) => (entry.message_id === reportedId ? { ...entry, text: `${entry.text} (changed)` } : entry));
      const refused = await callApiStatus(ben.page, `/chats/${chat!.id}/messages/${reportedId}/report`, 'POST', { reason: 'spam', franked: tampered });
      expect(refused.status, JSON.stringify(refused.body)).toBe(422);
    } finally {
      await anna.context.close();
      await ben.context.close();
    }
  });
});
