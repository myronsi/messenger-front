import { expect, test } from '@playwright/test';
import {
  attachAndSend, bubble, callApi, callApiStatus, deleteAccounts, drawPngs, encryptionLine, expectAttachShown, reportAsSpam, signedUp, switchedChat,
  turnOnHistoryProtection,
} from './e2ee';
import { acceptChatRequestIfPresent, openChatFromList, openPreviewChat, sendMessage } from './helpers';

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

      const report = await reportAsSpam(ben.page, texts[1]);
      expect(report.status, JSON.stringify(report.answer)).toBeLessThan(300);
      await expect(ben.page.getByText('Report sent. Thank you.')).toBeVisible();

      const { franked } = report;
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

  test('reporting an encrypted photo sends its whole content with the file key, and the server refuses a changed key', async ({ browser }) => {
    test.skip(process.env.E2E_E2EE_PHOTOS !== '1', 'Needs encrypted photos and franked media reports in the front (F6b); set E2E_E2EE_PHOTOS=1');
    test.setTimeout(240_000);
    const anna = await signedUp(browser, 'e2ee_anna');
    const ben = await signedUp(browser, 'e2ee_ben');
    const run = Date.now().toString(36);
    const caption = `reported photo ${run}`;
    try {
      const chatId = await switchedChat(anna, ben, `hello before the switch ${run}`);
      await expectAttachShown(anna.page);
      await attachAndSend(anna.page, await drawPngs(anna.page, run, 1), caption);
      await expect(bubble(ben.page, caption)).toBeVisible({ timeout: 60_000 });
      const reportedId = await bubble(ben.page, caption).getAttribute('data-message-id');

      const report = await reportAsSpam(ben.page, caption);
      expect(report.status, JSON.stringify(report.answer)).toBeLessThan(300);
      await expect(ben.page.getByText('Report sent. Thank you.')).toBeVisible();
      const entry = report.franked.find((item) => item.message_id === reportedId);
      expect(entry, 'franked entry of the reported photo').toBeDefined();
      expect(entry).not.toHaveProperty('text');
      expect(entry!.content).toMatchObject({ msgtype: 'm.image', body: caption, file: { v: 'v2', key: { alg: 'A256CTR' } } });
      expect(entry!.content).not.toHaveProperty('franking_key');

      const file = entry!.content!.file as { key: { k: string } };
      const changed = { ...file, key: { ...file.key, k: `${file.key.k.startsWith('A') ? 'B' : 'A'}${file.key.k.slice(1)}` } };
      const tampered = report.franked.map((item) => (item === entry ? { ...item, content: { ...item.content, file: changed } } : item));
      const refused = await callApiStatus(ben.page, `/chats/${chatId}/messages/${reportedId}/report`, 'POST', { reason: 'spam', franked: tampered });
      expect(refused.status, JSON.stringify(refused.body)).toBe(422);
    } finally {
      await deleteAccounts([anna, ben]);
      await anna.context.close();
      await ben.context.close();
    }
  });
});
