import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  closeProfile, confirmRecoveryReceipt, createEnglishContext, openChatFromList, openProfile, openSecuritySetting, waitForLoginPage, waitForMessenger,
} from './helpers';
import {
  bubble, callApi, deleteAccounts, notDecrypted, reopenChat, signedUp, signedUpWithoutProtection, signIn, switchedChat, typeAndSend, type HistoryItem,
  type Person,
} from './e2ee';

const verificationDialog = (page: Page) => page.getByTestId('verification-dialog');
const protectedStatus = /^History protected\./;
const otherDeviceStatus = /^Set up on another device\. Verify this device with that one/;
const signInQuestion = 'Is this you signing in?';
const notVerified = /nothing was verified|Nothing was changed|Cancelled on the other device/;
const undecrypted = (page: Page) => page.locator('[data-message-id]').filter({ hasText: notDecrypted });

const signedInAgain = async (browser: Browser, person: Person): Promise<Person> => {
  const context = await createEnglishContext(browser);
  const page = await context.newPage();
  await page.goto('/login');
  await signIn(page, person.user);
  await waitForMessenger(page);
  return { context, page, user: person.user };
};

const signedInByQr = async (browser: Browser, trusted: Person): Promise<Person> => {
  const context = await createEnglishContext(browser);
  const page = await context.newPage();
  await page.goto('/login');
  await waitForLoginPage(page);
  const created = page.waitForResponse((response) => response.url().endsWith('/auth/qr-login') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Sign in with QR code', exact: true }).click();
  const { url } = await (await created).json() as { url: string };
  await trusted.page.goto(new URL(url, page.url()).pathname);
  await expect(trusted.page.getByRole('heading', { name: 'Sign in on another device?', level: 1 })).toBeVisible({ timeout: 30_000 });
  await trusted.page.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(trusted.page.getByText('Done — the other device is signed in', { exact: true })).toBeVisible({ timeout: 30_000 });
  await trusted.page.getByRole('button', { name: 'Back to chats', exact: true }).click();
  await waitForMessenger(trusted.page);
  await waitForMessenger(page);
  return { context, page, user: trusted.user };
};

const openHistoryProtection = async (page: Page) => {
  await openProfile(page);
  await openSecuritySetting(page, 'Recovery', 'History protection');
};

const compareEmoji = async (starter: Page, other: Page, request: string | RegExp, own: boolean) => {
  const otherDialog = verificationDialog(other);
  await expect(otherDialog).toContainText(request, { timeout: 30_000 });
  await otherDialog.getByRole('button', { name: own ? 'Approve' : 'Accept', exact: true }).click();
  if (own) {
    await expect(otherDialog.getByTestId('verification-qr')).toBeVisible({ timeout: 30_000 });
    await verificationDialog(starter).getByRole('button', { name: 'Use emoji instead', exact: true }).click();
  }
  const starterEmoji = verificationDialog(starter).getByTestId('verification-emoji');
  const otherEmoji = otherDialog.getByTestId('verification-emoji');
  await expect(starterEmoji).toBeVisible({ timeout: 30_000 });
  await expect(otherEmoji).toBeVisible({ timeout: 30_000 });
  const shown = await starterEmoji.innerText();
  expect(shown.trim()).not.toBe('');
  expect(await otherEmoji.innerText()).toBe(shown);
};

const closeDialogs = async (...pages: Page[]) => {
  for (const page of pages) {
    await verificationDialog(page).getByRole('button', { name: 'Close', exact: true }).click();
    await expect(verificationDialog(page)).toHaveCount(0);
  }
};

const startOwnVerification = async (oldDevice: Page, newDevice: Page) => {
  await openHistoryProtection(newDevice);
  await expect(newDevice.getByText(otherDeviceStatus)).toBeVisible({ timeout: 30_000 });
  await newDevice.getByRole('button', { name: 'Verify with another device', exact: true }).click({ timeout: 30_000 });
  await compareEmoji(newDevice, oldDevice, signInQuestion, true);
};

const closeAll = async (people: (Person | null)[]) => {
  for (const person of people) await person?.context.close();
};

type SharedHistory = { anna: Person; ben: Person; history: string; opened: Person[] };

const withSharedHistory = async (browser: Browser, moment: string, body: (scene: SharedHistory) => Promise<void>) => {
  const run = Date.now().toString(36);
  const anna = await signedUp(browser, 'e2ee_anna');
  const ben = await signedUpWithoutProtection(browser, 'e2ee_ben');
  const opened: Person[] = [];
  try {
    await switchedChat(anna, ben, `opener ${run}`);
    const history = `history before ${moment} ${run}`;
    await typeAndSend(anna.page, history);
    await expect(bubble(ben.page, history)).toBeVisible({ timeout: 30_000 });
    await body({ anna, ben, history, opened });
  } finally {
    await deleteAccounts([anna, ben]);
    await closeAll([anna, ben, ...opened]);
  }
};

test.describe('E2EE device verification on a backend with E2EE on', () => {
  test.skip(process.env.E2E_E2EE !== '1', 'Needs a backend with E2EE on; see e2e/smoke/README.md');

  test('a second sign-in verified with emoji on the first device reads the encrypted history without the recovery key', async ({ browser }) => {
    test.setTimeout(240_000);
    await withSharedHistory(browser, 'the second device', async ({ anna, ben, history, opened }) => {
      const second = await signedInAgain(browser, anna);
      opened.push(second);
      await expect(verificationDialog(second.page)).toContainText('On your other device, tap Approve.', { timeout: 30_000 });
      await compareEmoji(second.page, anna.page, signInQuestion, true);
      await verificationDialog(second.page).getByRole('button', { name: 'They match', exact: true }).click();
      await verificationDialog(anna.page).getByRole('button', { name: 'They match', exact: true }).click();
      await expect(verificationDialog(second.page)).toContainText('This device is verified.', { timeout: 30_000 });
      await expect(verificationDialog(anna.page)).toContainText('Your other device is verified', { timeout: 30_000 });
      await closeDialogs(second.page, anna.page);
      await openHistoryProtection(second.page);
      await expect(second.page.getByText(protectedStatus)).toBeVisible({ timeout: 30_000 });

      await closeProfile(second.page);
      await openChatFromList(second.page, ben.user.username);
      await expect(bubble(second.page, history)).toBeVisible({ timeout: 60_000 });
      await expect(undecrypted(second.page)).toHaveCount(0, { timeout: 30_000 });
    });
  });

  test('a device signed in by QR approval gets no keys, and a mismatched emoji comparison changes nothing', async ({ browser }) => {
    test.setTimeout(240_000);
    await withSharedHistory(browser, 'the QR sign-in', async ({ anna, ben, history, opened }) => {
      const second = await signedInByQr(browser, anna);
      opened.push(second);
      await openChatFromList(second.page, ben.user.username);
      await expect(undecrypted(second.page).first()).toBeVisible({ timeout: 30_000 });
      await expect(bubble(second.page, history)).toHaveCount(0);
      await expect(verificationDialog(anna.page)).toHaveCount(0);

      await startOwnVerification(anna.page, second.page);
      await verificationDialog(second.page).getByRole('button', { name: "They don't match", exact: true }).click();
      await expect(verificationDialog(second.page)).toContainText(notVerified, { timeout: 30_000 });
      await expect(verificationDialog(anna.page)).toContainText(notVerified, { timeout: 30_000 });
      await closeDialogs(second.page, anna.page);
      await expect(second.page.getByText(otherDeviceStatus)).toBeVisible({ timeout: 30_000 });

      await closeProfile(second.page);
      await reopenChat(second.page, ben.user.username);
      await expect(undecrypted(second.page).first()).toBeVisible({ timeout: 30_000 });
      await expect(bubble(second.page, history)).toHaveCount(0);
    });
  });

  test('a contact verified with emoji shows Verified, and a changed identity pauses sending until OK', async ({ browser }) => {
    test.setTimeout(300_000);
    const run = Date.now().toString(36);
    const anna = await signedUp(browser, 'e2ee_anna');
    const ben = await signedUpWithoutProtection(browser, 'e2ee_ben');
    let benNew: Person | null = null;
    try {
      const chatId = await switchedChat(anna, ben, `opener ${run}`);
      await anna.page.getByTestId('chat-header').getByRole('button').filter({ hasText: ben.user.displayName }).first().click();
      const section = anna.page.getByTestId('contact-verification');
      await section.getByRole('button', { name: 'Verify', exact: true }).click({ timeout: 30_000 });
      await compareEmoji(anna.page, ben.page, 'wants to verify you', false);
      await verificationDialog(anna.page).getByRole('button', { name: 'They match', exact: true }).click();
      await verificationDialog(ben.page).getByRole('button', { name: 'They match', exact: true }).click();
      await expect(verificationDialog(anna.page)).toContainText('is verified.', { timeout: 30_000 });
      await expect(verificationDialog(ben.page)).toContainText('is verified.', { timeout: 30_000 });
      await closeDialogs(anna.page, ben.page);
      await expect(section.getByText('Verified', { exact: true })).toBeVisible({ timeout: 30_000 });
      await anna.page.screenshot({ path: test.info().outputPath('contact-verified.png') });

      const profile = anna.page.getByRole('dialog', { name: 'User Profile' });
      await profile.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(profile).toHaveCount(0);
      await expect(anna.page.getByTestId('message-input-field')).toBeVisible();
      benNew = await signedInAgain(browser, ben);
      await verificationDialog(benNew.page).getByRole('button', { name: 'Try another way', exact: true }).click({ timeout: 30_000 });
      await expect(verificationDialog(benNew.page)).toHaveCount(0);
      await expect(benNew.page.getByText(otherDeviceStatus)).toBeVisible({ timeout: 30_000 });
      await benNew.page.getByRole('button', { name: 'Set up again on this device', exact: true }).click();
      await benNew.page.getByRole('button', { name: 'Set up again anyway', exact: true }).click();
      await confirmRecoveryReceipt(benNew.page);
      await benNew.page.getByLabel('Current password', { exact: true }).fill(ben.user.password);
      await benNew.page.getByRole('button', { name: 'Turn on', exact: true }).click();
      await expect(benNew.page.getByText('History protection is on.', { exact: true })).toBeVisible({ timeout: 30_000 });
      await closeProfile(benNew.page);

      const warning = anna.page.getByTestId('contact-identity-changed');
      await expect(warning).toContainText('Sending is paused until you accept the change or verify again.', { timeout: 60_000 });
      await expect(warning.getByRole('button', { name: 'Verify again', exact: true })).toBeVisible();
      await anna.page.screenshot({ path: test.info().outputPath('identity-changed.png') });

      const serverCount = async () => (await callApi<{ items: HistoryItem[] }>(anna.page, `/chats/${chatId}/messages`)).items.length;
      const before = await serverCount();
      const paused = `paused while the keys changed ${run}`;
      await typeAndSend(anna.page, paused);
      await openChatFromList(benNew.page, anna.user.username);
      await benNew.page.waitForTimeout(10_000);
      await expect(bubble(benNew.page, paused)).toHaveCount(0);
      test.info().annotations.push({ type: 'paused send', description: `server messages before ${before}, after ${await serverCount()}` });

      await warning.getByRole('button', { name: 'OK', exact: true }).click();
      await expect(warning).toHaveCount(0, { timeout: 30_000 });
      const resumed = `sent after OK ${run}`;
      await typeAndSend(anna.page, resumed);
      await expect(bubble(benNew.page, resumed)).toBeVisible({ timeout: 60_000 });
      test.info().annotations.push({ type: 'paused message after OK', description: `readable on the new device: ${await bubble(benNew.page, paused).count()}` });
    } finally {
      await deleteAccounts([anna, ben]);
      await closeAll([anna, ben, benNew]);
    }
  });
});
