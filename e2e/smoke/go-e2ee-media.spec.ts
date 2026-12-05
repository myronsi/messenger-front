import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  bubble, callApi, callApiStatus, encryptionLine, notDecrypted, reopenChat, signedUp, turnOnHistoryProtection, typeAndSend, type HistoryItem, type Person,
} from './e2ee';
import { FAKE_MEDIA_ARGS } from './callHelpers';
import { acceptChatRequestIfPresent, openChatFromList, openPreviewChat, pageAccessToken, sendMessage } from './helpers';

const ENCRYPTED_MEDIA_API = '2.1.0-alpha.72';

const parseVersion = (version: string) => {
  const plain = version.split('+')[0];
  const dash = plain.indexOf('-');
  const core = dash === -1 ? plain : plain.slice(0, dash);
  return { core: core.split('.').map(Number), pre: dash === -1 ? [] : plain.slice(dash + 1).split('.') };
};

const compareIdentifiers = (left: string, right: string) => {
  const leftNumeric = /^\d+$/.test(left);
  const rightNumeric = /^\d+$/.test(right);
  if (leftNumeric && rightNumeric) return Number(left) - Number(right);
  if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
  if (left === right) return 0;
  return left < right ? -1 : 1;
};

const compareVersions = (left: string, right: string) => {
  const a = parseVersion(left);
  const b = parseVersion(right);
  for (let index = 0; index < 3; index += 1) {
    if (a.core[index] !== b.core[index]) return a.core[index] - b.core[index];
  }
  if (!a.pre.length || !b.pre.length) return b.pre.length - a.pre.length;
  for (let index = 0; index < Math.min(a.pre.length, b.pre.length); index += 1) {
    const order = compareIdentifiers(a.pre[index], b.pre[index]);
    if (order !== 0) return order;
  }
  return a.pre.length - b.pre.length;
};

const hasEncryptedMedia = (version: string) => compareVersions(version, ENCRYPTED_MEDIA_API) >= 0;

type StoredAttachment = {
  id: string; url: string; kind: string; filename: string; content_type: string; encrypted?: boolean;
  width?: number | null; thumbnail_url: string | null; display_url: string | null;
};
type MediaItem = HistoryItem & { attachment?: StoredAttachment | null; attachments?: StoredAttachment[] };
type PickedFile = { name: string; mimeType: string; buffer: Buffer };

const switchedChat = async (anna: Person, ben: Person, opener: string) => {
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

const expectAttachShown = async (page: Page) => {
  await expect(page.getByTestId('attach-menu-button'), 'attach button in the encrypted chat').toBeVisible({ timeout: 15_000 });
};

const attachAndSend = async (page: Page, files: PickedFile[], caption: string) => {
  await page.getByTestId('message-file-input').setInputFiles(files);
  await typeAndSend(page, caption);
  await expect(bubble(page, caption)).toBeVisible({ timeout: 60_000 });
  await expect(bubble(page, caption).getByTestId('file-transfer-status')).toHaveCount(0, { timeout: 60_000 });
};

const downloadFrom = async (page: Page, message: Locator) => {
  const [download] = await Promise.all([page.waitForEvent('download'), message.getByTestId('download-file').click()]);
  return { name: download.suggestedFilename(), body: await readFile(await download.path()) };
};

const decodedImages = (message: Locator) => message.locator('img').evaluateAll((images) =>
  images.filter((image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 100).length);

const storedBytes = async (page: Page, url: string) => {
  const token = await pageAccessToken(page);
  const address = new URL(url, process.env.E2E_API_URL).href;
  const first = await page.request.get(address, { headers: { Authorization: `Bearer ${token}` }, maxRedirects: 0 });
  const answer = first.status() === 302 ? await page.request.get(new URL(first.headers().location, address).href) : first;
  expect(answer.status(), `GET ${url}`).toBe(200);
  return { type: answer.headers()['content-type'], body: await answer.body() };
};

const plainFileSend = async (page: Page, chatId: string) => {
  const token = await pageAccessToken(page);
  return page.evaluate(async ({ api, token, chatId }) => {
    const headers = { Authorization: `Bearer ${token}` };
    const upload = new FormData();
    upload.set('file', new File(['a plain upload'], 'plain.txt', { type: 'text/plain' }));
    upload.set('purpose', 'message');
    upload.set('kind', 'file');
    const stored = await fetch(`${api}/attachments`, { method: 'POST', headers, body: upload });
    const { id } = await stored.json() as { id: string };
    const send = await fetch(`${api}/chats/${chatId}/messages`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'file', attachment_id: id, client_temp_id: crypto.randomUUID() }),
    });
    return { uploaded: stored.ok, status: send.status, code: (await send.json().catch(() => null) as { code?: string } | null)?.code };
  }, { api: process.env.E2E_API_URL, token, chatId });
};

const deleteAccounts = async (people: Person[]) => {
  for (const person of people) {
    const answer = await callApiStatus(person.page, '/me', 'DELETE', { password: person.user.password }).catch(() => null);
    expect.soft(answer?.status, 'DELETE /me of a throwaway account').toBe(204);
  }
};

const imageSignatures = [[0x89, 0x50, 0x4e, 0x47], [0xff, 0xd8, 0xff], [0x52, 0x49, 0x46, 0x46], [0x47, 0x49, 0x46, 0x38]];

const startsLikeImage = (body: Buffer) => imageSignatures.some((signature) => signature.every((byte, index) => body[index] === byte));

const drawPngs = async (page: Page, run: string, count: number): Promise<PickedFile[]> => {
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

test.describe('E2EE milestone 3 media on a backend with encrypted uploads', () => {
  test.skip(process.env.E2E_E2EE !== '1', 'Needs a backend with E2EE on; see e2e/smoke/README.md');

  test.beforeEach(async ({ request }) => {
    const meta = await (await request.get(`${process.env.E2E_API_URL}/meta`)).json() as { api_version: string };
    test.skip(!hasEncryptedMedia(meta.api_version), `Backend contract ${meta.api_version} is older than ${ENCRYPTED_MEDIA_API}`);
  });

  test('an encrypted file with a caption reaches the other side, downloads byte for byte before and after a reload, and the server stores only ciphertext', async ({ browser }) => {
    test.skip(process.env.E2E_E2EE_FILES !== '1', 'Needs encrypted files in the front (F6a); set E2E_E2EE_FILES=1');
    test.setTimeout(300_000);
    const anna = await signedUp(browser, 'e2ee_anna');
    const ben = await signedUp(browser, 'e2ee_ben');
    const run = Date.now().toString(36);
    const marker = `m3 smoke file body ${run}`;
    const file = { name: `m3-smoke-${run}.txt`, mimeType: 'text/plain', buffer: Buffer.from(`${marker}\n`.repeat(200)) };
    const caption = `file caption ${run}`;
    try {
      const chatId = await switchedChat(anna, ben, `hello before the switch ${run}`);
      await expectAttachShown(anna.page);

      await attachAndSend(anna.page, [file], caption);
      const received = bubble(ben.page, file.name);
      await expect(received).toBeVisible({ timeout: 60_000 });
      await expect(received).toContainText(caption);
      await expect(received).not.toContainText(notDecrypted);
      const downloaded = await downloadFrom(ben.page, received);
      expect(downloaded.name).toBe(file.name);
      expect(downloaded.body.equals(file.buffer), 'downloaded bytes equal the sent file').toBe(true);

      const history = await callApi<{ items: MediaItem[] }>(ben.page, `/chats/${chatId}/messages`);
      const raw = JSON.stringify(history);
      for (const secret of [file.name, caption, marker]) expect(raw, 'plaintext on the server').not.toContain(secret);
      const files = history.items.filter((item) => item.type === 'file' && !item.is_deleted);
      expect(files).toHaveLength(1);
      expect(files[0].content).toBeNull();
      expect(files[0].encrypted?.ciphertext).toBeTruthy();
      expect(files[0].attachment).toMatchObject({
        encrypted: true, filename: '', content_type: 'application/octet-stream', thumbnail_url: null, display_url: null,
      });
      const stored = await storedBytes(ben.page, files[0].attachment!.url);
      expect(stored.type).toContain('application/octet-stream');
      expect(stored.body.length).toBeGreaterThan(0);
      expect(stored.body.equals(file.buffer)).toBe(false);
      expect(stored.body.includes(marker), 'stored file holds the plaintext').toBe(false);

      const plain = await plainFileSend(anna.page, chatId);
      expect(plain.uploaded, 'plain upload').toBe(true);
      expect(plain.status, 'plain file send to an encrypted chat').toBe(409);
      expect(plain.code).toBe('chat_encrypted');

      await reopenChat(anna.page, ben.user.username);
      await reopenChat(ben.page, anna.user.username);
      for (const viewer of [anna.page, ben.page]) {
        await expect(bubble(viewer, file.name)).toBeVisible({ timeout: 30_000 });
        await expect(bubble(viewer, file.name)).toContainText(caption);
        await expect(viewer.locator('[data-message-id]').filter({ hasText: notDecrypted })).toHaveCount(0);
      }
      const again = await downloadFrom(ben.page, bubble(ben.page, file.name));
      expect(again.body.equals(file.buffer), 'downloaded bytes after a reload').toBe(true);
    } finally {
      await deleteAccounts([anna, ben]);
      await anna.context.close();
      await ben.context.close();
    }
  });

  test('an encrypted photo and an album of three show decoded on the other side and after a reload, and the server stores only ciphertext', async ({ browser }) => {
    test.skip(process.env.E2E_E2EE_PHOTOS !== '1', 'Needs encrypted photos and albums in the front (F6b); set E2E_E2EE_PHOTOS=1');
    test.setTimeout(300_000);
    const anna = await signedUp(browser, 'e2ee_anna');
    const ben = await signedUp(browser, 'e2ee_ben');
    const run = Date.now().toString(36);
    const photoCaption = `photo caption ${run}`;
    const albumCaption = `album caption ${run}`;
    try {
      const chatId = await switchedChat(anna, ben, `hello before the switch ${run}`);
      await expectAttachShown(anna.page);
      const images = await drawPngs(anna.page, run, 4);

      await attachAndSend(anna.page, images.slice(0, 1), photoCaption);
      await attachAndSend(anna.page, images.slice(1), albumCaption);
      await expect(bubble(ben.page, albumCaption)).toBeVisible({ timeout: 60_000 });

      const history = await callApi<{ items: MediaItem[] }>(ben.page, `/chats/${chatId}/messages`);
      const raw = JSON.stringify(history);
      for (const secret of [photoCaption, albumCaption, ...images.map((image) => image.name)]) expect(raw, 'plaintext on the server').not.toContain(secret);
      const media = history.items.filter((item) => item.type === 'file' && !item.is_deleted);
      expect(media).toHaveLength(2);
      expect(media.every((item) => item.content === null && !!item.encrypted?.ciphertext)).toBe(true);
      const album = media.find((item) => item.attachments?.length === 3);
      const photo = media.find((item) => item !== album);
      expect(album, 'album with three attachments').toBeDefined();
      for (const attachment of [photo!.attachment!, ...album!.attachments!]) {
        expect(attachment).toMatchObject({ encrypted: true, kind: 'image', filename: '', content_type: 'application/octet-stream', thumbnail_url: null, display_url: null });
        expect(attachment.width ?? null).toBeNull();
      }
      for (const attachment of [photo!.attachment!, album!.attachments![0]]) {
        const stored = await storedBytes(ben.page, attachment.url);
        expect(stored.type).toContain('application/octet-stream');
        expect(startsLikeImage(stored.body), 'stored photo starts like an image').toBe(false);
      }

      const showsDecoded = async (viewer: Page) => {
        const sentPhoto = bubble(viewer, photoCaption);
        const sentAlbum = bubble(viewer, albumCaption);
        await sentPhoto.scrollIntoViewIfNeeded();
        await expect.poll(() => decodedImages(sentPhoto), { timeout: 60_000, message: 'decoded photo' }).toBeGreaterThanOrEqual(1);
        await sentAlbum.scrollIntoViewIfNeeded();
        await expect(sentAlbum.getByTestId('message-album')).toBeVisible();
        await expect.poll(() => decodedImages(sentAlbum), { timeout: 60_000, message: 'decoded album images' }).toBeGreaterThanOrEqual(3);
        await expect(viewer.locator('[data-message-id]').filter({ hasText: notDecrypted })).toHaveCount(0);
      };
      await showsDecoded(ben.page);
      await reopenChat(anna.page, ben.user.username);
      await reopenChat(ben.page, anna.user.username);
      await showsDecoded(anna.page);
      await showsDecoded(ben.page);
    } finally {
      await deleteAccounts([anna, ben]);
      await anna.context.close();
      await ben.context.close();
    }
  });
});

test.describe('E2EE milestone 3 voice messages on a backend with encrypted uploads', () => {
  test.skip(process.env.E2E_E2EE !== '1', 'Needs a backend with E2EE on; see e2e/smoke/README.md');
  test.use({ launchOptions: { args: FAKE_MEDIA_ARGS } });

  test.beforeEach(async ({ request }) => {
    const meta = await (await request.get(`${process.env.E2E_API_URL}/meta`)).json() as { api_version: string };
    test.skip(!hasEncryptedMedia(meta.api_version), `Backend contract ${meta.api_version} is older than ${ENCRYPTED_MEDIA_API}`);
  });

  test('a voice message recorded in an encrypted chat plays on the other side after a reload, and the server stores only ciphertext', async ({ browser }) => {
    test.skip(process.env.E2E_E2EE_VOICE !== '1', 'Needs encrypted voice messages in the front (F7); set E2E_E2EE_VOICE=1');
    test.setTimeout(300_000);
    const anna = await signedUp(browser, 'e2ee_anna');
    const ben = await signedUp(browser, 'e2ee_ben');
    const run = Date.now().toString(36);
    try {
      const chatId = await switchedChat(anna, ben, `hello before the switch ${run}`);
      await anna.context.grantPermissions(['microphone']);
      await anna.page.getByRole('button', { name: 'Hold to record a voice message' }).hover();
      await anna.page.mouse.down();
      await expect(anna.page.getByTestId('recording-bar')).toBeVisible({ timeout: 15_000 });
      await anna.page.waitForTimeout(2_500);
      await anna.page.mouse.up();

      const voices = async () => (await callApi<{ items: MediaItem[] }>(ben.page, `/chats/${chatId}/messages`)).items
        .filter((item) => item.type === 'voice' && !item.is_deleted);
      await expect.poll(async () => (await voices()).length, { timeout: 60_000, message: 'one voice message on the server' }).toBe(1);
      const [voice] = await voices();
      expect(voice.content).toBeNull();
      expect(voice.encrypted?.ciphertext).toBeTruthy();
      const attachment = voice.attachment ?? voice.attachments?.[0];
      expect(attachment).toMatchObject({ encrypted: true, kind: 'voice', filename: '', content_type: 'application/octet-stream' });
      const stored = await storedBytes(ben.page, attachment!.url);
      const opening = stored.body.subarray(0, 4).toString('latin1');
      expect(['\x1aE\xdf\xa3', 'OggS', 'RIFF'], 'stored voice starts like an audio file').not.toContain(opening);

      for (const [viewer, peer] of [[ben, anna], [anna, ben]] as const) {
        await reopenChat(viewer.page, peer.user.username);
        const message = viewer.page.locator(`[data-message-id="${voice.id}"]`);
        await expect(message.getByTestId('encrypted-audio')).toBeVisible({ timeout: 60_000 });
        await expect(message).not.toContainText(notDecrypted);
        await message.getByRole('button', { name: /^Play / }).click();
        await expect(message.getByRole('button', { name: /^Pause / }), 'decrypted voice message plays').toBeVisible({ timeout: 30_000 });
        await message.getByRole('button', { name: /^Pause / }).click();
      }
    } finally {
      await deleteAccounts([anna, ben]);
      await anna.context.close();
      await ben.context.close();
    }
  });
});
