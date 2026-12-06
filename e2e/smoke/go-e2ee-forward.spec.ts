import { expect, test, type Page } from '@playwright/test';
import {
  attachAndSend, bubble, callApi, deleteAccounts, drawPngs, encryptionLine, expectAttachShown, notDecrypted, signedUp,
  switchedChat, turnOnHistoryProtection, type HistoryItem, type Person,
} from './e2ee';
import { acceptChatRequestIfPresent, openChatFromList, openPreviewChat, sendMessage } from './helpers';

type StoredAttachment = { id: string; part?: 'thumbnail' | 'display' | null };
type ForwardedItem = HistoryItem & {
  attachment?: StoredAttachment | null; attachments?: StoredAttachment[]; forwarded_from?: { message_id?: string } | null;
};

const decodedImages = (page: Page, text: string) => bubble(page, text).locator('img').evaluateAll((images) =>
  images.filter((image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 100).length);

const encryptedChatWith = async (owner: Person, other: Person, opener: string) => {
  await turnOnHistoryProtection(other.page, other.user);
  await openPreviewChat(owner.page, other.user.username);
  await sendMessage(owner.page, opener);
  await expect(encryptionLine(owner.page)).toBeVisible({ timeout: 30_000 });
  if (!await acceptChatRequestIfPresent(other.page, owner.user.username)) await openChatFromList(other.page, owner.user.username);
  await expect(encryptionLine(other.page)).toBeVisible({ timeout: 30_000 });
  const chats = await callApi<{ items: { id: string; encrypted_since?: string | null }[] }>(other.page, '/chats');
  return chats.items.find((item) => item.encrypted_since)!.id;
};

const mainFile = (item: ForwardedItem) => item.attachment?.id ?? item.attachments?.find((attachment) => !attachment.part)?.id;

test.describe('E2EE forwards between encrypted chats', () => {
  test.skip(process.env.E2E_E2EE !== '1' || process.env.E2E_E2EE_FORWARDS !== '1', 'Needs E2EE on and forwards in the front (F13); set E2E_E2EE_FORWARDS=1');

  test('a photo forwarded from one encrypted chat to another shows decoded with "Forwarded from", without a new upload', async ({ browser }) => {
    test.setTimeout(360_000);
    const anna = await signedUp(browser, 'e2ee_anna');
    const ben = await signedUp(browser, 'e2ee_ben');
    const cleo = await signedUp(browser, 'e2ee_cleo');
    const run = Date.now().toString(36);
    const caption = `forwarded photo ${run}`;
    try {
      const benChat = await switchedChat(anna, ben, `hello ben ${run}`);
      const cleoChat = await encryptedChatWith(anna, cleo, `hello cleo ${run}`);
      await openChatFromList(anna.page, ben.user.username);
      await expectAttachShown(anna.page);
      await attachAndSend(anna.page, await drawPngs(anna.page, run, 1), caption);

      const uploads: string[] = [];
      anna.page.on('request', (request) => {
        if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/attachments')) uploads.push(request.url());
      });
      await bubble(anna.page, caption).click({ button: 'right' });
      await anna.page.getByRole('button', { name: 'Forward', exact: true }).click();
      await anna.page.getByTestId('forward-target').filter({ hasText: cleo.user.username }).click();
      await expect(anna.page.getByRole('dialog')).toBeHidden({ timeout: 60_000 });
      expect(uploads, 'no upload for a forward between encrypted chats').toEqual([]);

      await openChatFromList(cleo.page, anna.user.username);
      const received = bubble(cleo.page, caption);
      await expect(received).toBeVisible({ timeout: 60_000 });
      await expect(received).toContainText('Forwarded from');
      await expect.poll(() => decodedImages(cleo.page, caption), { timeout: 60_000, message: 'decoded forwarded photo' }).toBeGreaterThanOrEqual(1);
      await expect(cleo.page.locator('[data-message-id]').filter({ hasText: notDecrypted })).toHaveCount(0);

      const original = (await callApi<{ items: ForwardedItem[] }>(ben.page, `/chats/${benChat}/messages`)).items.find((item) => item.type === 'file');
      const copy = (await callApi<{ items: ForwardedItem[] }>(cleo.page, `/chats/${cleoChat}/messages`)).items.find((item) => item.type === 'file');
      expect(copy?.encrypted?.ciphertext, 'the copy is an envelope').toBeTruthy();
      expect(copy?.content ?? null).toBeNull();
      expect(copy?.forwarded_from?.message_id).toBe(original?.id);
      expect(mainFile(copy!), 'the copy links the same encrypted file').toBe(mainFile(original!));
      expect(JSON.stringify(copy)).not.toContain(caption);
    } finally {
      await deleteAccounts([anna, ben, cleo]);
      await anna.context.close();
      await ben.context.close();
      await cleo.context.close();
    }
  });
});
