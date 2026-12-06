import { expect, test, type Response } from '@playwright/test';
import { bubble, deleteAccounts, encryptionLine, reopenChat, signedUp, turnOnHistoryProtection } from './e2ee';
import { acceptChatRequestIfPresent, openChatFromList, openPreviewChat, sendMessage } from './helpers';

const OLDER = 'Messages above this line are not end-to-end encrypted.';
const ALL = 'Messages are end-to-end encrypted.';

test.describe('E2EE old history clear on a backend with E2EE on', () => {
  test.skip(process.env.E2E_E2EE !== '1', 'Needs a backend with E2EE on; see e2e/smoke/README.md');

  test('deleting the older messages for everyone removes the plain history and the other side sees the line change', async ({ browser }) => {
    test.setTimeout(300_000);
    const anna = await signedUp(browser, 'e2ee_anna');
    const ben = await signedUp(browser, 'e2ee_ben');
    const plain = `plain before the switch ${Date.now().toString(36)}`;
    try {
      await turnOnHistoryProtection(anna.page, anna.user);
      await openPreviewChat(anna.page, ben.user.username);
      await sendMessage(anna.page, plain);
      if (!await acceptChatRequestIfPresent(ben.page, anna.user.username)) await openChatFromList(ben.page, anna.user.username);
      await expect(bubble(ben.page, plain)).toBeVisible({ timeout: 30_000 });

      await turnOnHistoryProtection(ben.page, ben.user);
      await reopenChat(ben.page, anna.user.username);
      await expect(encryptionLine(ben.page)).toHaveText(new RegExp(OLDER), { timeout: 30_000 });
      await reopenChat(anna.page, ben.user.username);
      await expect(encryptionLine(anna.page)).toHaveText(new RegExp(OLDER), { timeout: 30_000 });

      await encryptionLine(anna.page).getByRole('button', { name: 'Delete older messages' }).click();
      const dialog = anna.page.getByRole('dialog', { name: 'Delete older messages?' });
      await dialog.getByRole('checkbox', { name: 'Delete for everyone' }).check();
      const isClear = (response: Response) => /\/chats\/[^/]+\/clear$/.test(response.url()) && response.request().method() === 'POST';
      const cleared = anna.page.waitForResponse(isClear, { timeout: 30_000 });
      await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
      const clear = await cleared;
      expect(clear.status()).toBeLessThan(300);
      expect(clear.request().postDataJSON()).toEqual({ scope: 'everyone', up_to: 'encryption' });

      for (const page of [anna.page, ben.page]) {
        await expect(encryptionLine(page)).toHaveText(ALL, { timeout: 30_000 });
        await expect(bubble(page, plain)).toHaveCount(0);
      }
      await reopenChat(ben.page, anna.user.username);
      await expect(encryptionLine(ben.page)).toHaveText(ALL, { timeout: 30_000 });
      await expect(bubble(ben.page, plain)).toHaveCount(0);
    } finally {
      await deleteAccounts([anna, ben]);
      await anna.context.close();
      await ben.context.close();
    }
  });
});
