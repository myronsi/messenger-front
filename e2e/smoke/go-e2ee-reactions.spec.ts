import { expect, test, type Locator, type Page } from '@playwright/test';
import { callApi, bubble, encryptionLine, reopenChat, signedUp, turnOnHistoryProtection } from './e2ee';
import { acceptChatRequestIfPresent, openChatFromList, openPreviewChat, sendMessage } from './helpers';

type ReactionHistory = {
  items: { id: string; reactions?: unknown[]; encrypted_reactions?: { reaction_id: string; encrypted: { ciphertext: string } }[]; reaction_total?: number }[];
};

const react = async (page: Page, message: Locator, emoji: string) => {
  await message.click({ button: 'right' });
  await page.getByTestId('reaction-menu').getByRole('button', { name: emoji, exact: true }).click();
};

const reactionOn = (message: Locator, emoji: string) => message.getByTestId('reaction-strip').locator(`[data-reaction="${emoji}"]`);

test.describe('E2EE reactions on a backend with E2EE on', () => {
  test.skip(process.env.E2E_E2EE !== '1', 'Needs a backend with E2EE on; see e2e/smoke/README.md');

  test('a reaction in an encrypted chat reaches the other side, adds up and is stored only as an envelope', async ({ browser }) => {
    test.setTimeout(240_000);
    const anna = await signedUp(browser, 'e2ee_anna');
    const ben = await signedUp(browser, 'e2ee_ben');
    const text = `react to me ${Date.now().toString(36)}`;
    try {
      await turnOnHistoryProtection(anna.page, anna.user);
      await turnOnHistoryProtection(ben.page, ben.user);
      await openPreviewChat(anna.page, ben.user.username);
      await sendMessage(anna.page, `hello ${text}`);
      await expect(encryptionLine(anna.page)).toBeVisible({ timeout: 30_000 });
      await sendMessage(anna.page, text);
      if (!await acceptChatRequestIfPresent(ben.page, anna.user.username)) await openChatFromList(ben.page, anna.user.username);
      await expect(bubble(ben.page, text).last()).toBeVisible({ timeout: 30_000 });

      await react(anna.page, bubble(anna.page, text).last(), '👍');
      await expect(reactionOn(bubble(ben.page, text).last(), '👍')).toBeVisible({ timeout: 30_000 });

      await react(ben.page, bubble(ben.page, text).last(), '👍');
      for (const viewer of [anna.page, ben.page]) {
        await expect(reactionOn(bubble(viewer, text).last(), '👍').getByTestId('reaction-count')).toHaveText('2', { timeout: 30_000 });
      }

      const chats = await callApi<{ items: { id: string; encrypted_since?: string | null }[] }>(ben.page, '/chats');
      const chat = chats.items.find((item) => item.encrypted_since);
      expect(chat, 'chat with encrypted_since').toBeDefined();
      const history = await callApi<ReactionHistory>(ben.page, `/chats/${chat!.id}/messages`);
      const target = history.items.find((item) => (item.encrypted_reactions ?? []).length > 0);
      expect(target?.encrypted_reactions).toHaveLength(2);
      expect(target?.reaction_total).toBe(2);
      expect(target?.reactions ?? []).toHaveLength(0);
      expect(JSON.stringify(history)).not.toContain('👍');

      await reopenChat(anna.page, ben.user.username);
      await expect(reactionOn(bubble(anna.page, text).last(), '👍').getByTestId('reaction-count')).toHaveText('2', { timeout: 30_000 });

      await reactionOn(bubble(anna.page, text).last(), '👍').click();
      await expect(reactionOn(bubble(ben.page, text).last(), '👍').getByTestId('reaction-count')).toHaveCount(0, { timeout: 30_000 });
      await expect(reactionOn(bubble(ben.page, text).last(), '👍')).toHaveAttribute('aria-pressed', 'true');
    } finally {
      await anna.context.close();
      await ben.context.close();
    }
  });
});
