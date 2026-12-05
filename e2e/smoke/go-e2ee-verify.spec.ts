import { expect, test } from '@playwright/test';
import { createEnglishContext, openProfile, openSecuritySetting, waitForMessenger } from './helpers';
import { signedUp, signIn, turnOnHistoryProtection } from './e2ee';

test.describe('E2EE device verification on a backend with E2EE on', () => {
  test.skip(process.env.E2E_E2EE !== '1', 'Needs a backend with E2EE on; see e2e/smoke/README.md');

  test('a second sign-in verifies itself with emoji on the first device and then has history protection on', async ({ browser }) => {
    test.setTimeout(180_000);
    const anna = await signedUp(browser, 'e2ee_anna');
    const second = await createEnglishContext(browser);
    try {
      await turnOnHistoryProtection(anna.page, anna.user);
      const page = await second.newPage();
      await page.goto('/login');
      await signIn(page, anna.user);
      await waitForMessenger(page);
      await openProfile(page);
      await openSecuritySetting(page, 'Recovery', 'History protection');
      await page.getByRole('button', { name: 'Verify with another device', exact: true }).click({ timeout: 30_000 });

      const oldDialog = anna.page.getByTestId('verification-dialog');
      const newDialog = page.getByTestId('verification-dialog');
      await expect(oldDialog).toContainText('asks to be verified', { timeout: 30_000 });
      await oldDialog.getByRole('button', { name: 'Accept', exact: true }).click();
      await expect(oldDialog.getByTestId('verification-qr')).toBeVisible({ timeout: 30_000 });
      await newDialog.getByRole('button', { name: 'Use emoji instead', exact: true }).click();
      await expect(newDialog.getByTestId('verification-emoji')).toBeVisible({ timeout: 30_000 });
      await expect(oldDialog.getByTestId('verification-emoji')).toBeVisible({ timeout: 30_000 });
      const shown = await newDialog.getByTestId('verification-emoji').innerText();
      expect(shown.trim()).not.toBe('');
      expect(await oldDialog.getByTestId('verification-emoji').innerText()).toBe(shown);

      await newDialog.getByRole('button', { name: 'They match', exact: true }).click();
      await oldDialog.getByRole('button', { name: 'They match', exact: true }).click();
      await expect(newDialog).toContainText('This device is verified.', { timeout: 30_000 });
      await expect(oldDialog).toContainText('Your other device is verified', { timeout: 30_000 });
      await newDialog.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(page.getByText(/^History protected\./)).toBeVisible({ timeout: 30_000 });
    } finally {
      await anna.context.close();
      await second.close();
    }
  });
});
