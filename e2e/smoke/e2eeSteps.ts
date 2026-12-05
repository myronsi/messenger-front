import { expect, type Browser, type Page } from '@playwright/test';
import {
  closeProfile, confirmRecoveryReceipt, createEnglishContext, createSmokeUser, openProfile, openSecuritySetting, registerUser, waitForLoginPage,
  type SmokeUser,
} from './helpers';

export const turnOnHistoryProtection = async (page: Page, user: SmokeUser) => {
  await openProfile(page);
  await openSecuritySetting(page, 'Recovery', 'History protection');
  await page.getByRole('button', { name: 'Turn on history protection', exact: true }).click({ timeout: 30_000 });
  await confirmRecoveryReceipt(page);
  await page.getByLabel('Current password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Turn on', exact: true }).click();
  await expect(page.getByText('History protection is on.', { exact: true })).toBeVisible({ timeout: 30_000 });
  await closeProfile(page);
};

export const signedUp = async (browser: Browser, label: string) => {
  const context = await createEnglishContext(browser);
  const page = await context.newPage();
  const user = createSmokeUser(label);
  await registerUser(page, user);
  return { context, page, user };
};

export const signIn = async (page: Page, user: SmokeUser) => {
  await waitForLoginPage(page);
  await page.getByLabel('Username').fill(user.username);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
};
