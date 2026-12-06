import { expect, test } from '@playwright/test';
import { callApi, deleteAccounts, signedUp, signedUpWithoutProtection, switchedChat, type HistoryItem } from './e2ee';

const SEALED_POLLS_ALPHA = 76;

const hasSealedPolls = (version: string) => {
  const alpha = /^2\.1\.0-alpha\.(\d+)/.exec(version);
  if (alpha) return Number(alpha[1]) >= SEALED_POLLS_ALPHA;
  return !version.startsWith('2.0.') && !version.startsWith('2.1.0-');
};

type PollItem = HistoryItem & { poll?: unknown; sealed_poll?: { quiz: boolean; anonymous: boolean } | null };

test.describe('E2EE sealed polls on a backend with B10', () => {
  test.skip(process.env.E2E_E2EE !== '1', 'Needs a backend with E2EE on; see e2e/smoke/README.md');

  test.beforeEach(async ({ request }) => {
    const meta = await (await request.get(`${process.env.E2E_API_URL}/meta`)).json() as { api_version: string };
    test.skip(!hasSealedPolls(meta.api_version), `Backend contract ${meta.api_version} has no sealed polls (alpha.${SEALED_POLLS_ALPHA})`);
  });

  test('a quiz in an encrypted chat stays sealed on the server, and its answer opens only after voting', async ({ browser }) => {
    test.setTimeout(240_000);
    const anna = await signedUp(browser, 'e2ee_anna');
    const ben = await signedUpWithoutProtection(browser, 'e2ee_ben');
    const run = Date.now().toString(36);
    const question = `Sealed quiz ${run}?`;
    const [wrong, right, why] = [`Red ${run}`, `Blue ${run}`, `Because ${run}`];
    try {
      const chatId = await switchedChat(anna, ben, `hello before the quiz ${run}`);
      await anna.page.getByTestId('attach-menu-button').click();
      await anna.page.getByRole('menuitem', { name: 'Poll' }).click();
      const composer = anna.page.getByTestId('poll-composer');
      await composer.getByRole('textbox', { name: 'Question', exact: true }).fill(question);
      await composer.getByRole('textbox', { name: 'Option 1', exact: true }).fill(wrong);
      await composer.getByRole('textbox', { name: 'Option 2', exact: true }).fill(right);
      await composer.getByRole('switch', { name: 'Quiz mode', exact: true }).click();
      await composer.getByRole('radio', { name: 'Option 2 is correct', exact: true }).click();
      await composer.getByRole('textbox', { name: 'Explanation', exact: true }).fill(why);
      await composer.getByRole('button', { name: 'Create quiz', exact: true }).click();
      await expect(composer).toBeHidden({ timeout: 30_000 });
      const annaPoll = anna.page.getByTestId('poll-message').filter({ hasText: question });
      await expect(annaPoll).toBeVisible({ timeout: 30_000 });

      let history: { items: PollItem[] } = { items: [] };
      await expect(async () => {
        history = await callApi<{ items: PollItem[] }>(anna.page, `/chats/${chatId}/messages`);
        expect(history.items.some((item) => item.type === 'poll'), 'the poll is stored').toBe(true);
      }).toPass({ timeout: 30_000 });
      const stored = history.items.find((item) => item.type === 'poll');
      expect(stored?.encrypted?.ciphertext, 'the poll is an envelope').toBeTruthy();
      expect(stored?.poll ?? null, 'no plain poll on the server').toBeNull();
      expect(stored?.sealed_poll).toMatchObject({ quiz: true, anonymous: true });
      for (const secret of [question, wrong, right, why]) expect(JSON.stringify(history), 'no question, option or explanation in the history').not.toContain(secret);

      const benPoll = ben.page.getByTestId('poll-message').filter({ hasText: question });
      await expect(benPoll).toBeVisible({ timeout: 30_000 });
      await expect(benPoll.getByText(why)).toHaveCount(0);
      await benPoll.getByRole('radio', { name: wrong }).click();
      await expect(benPoll.getByRole('button', { name: `${wrong}, Wrong answer` })).toBeVisible({ timeout: 30_000 });
      await expect(benPoll.getByRole('button', { name: `${right}, Correct answer` })).toBeVisible();
      await expect(benPoll.getByText(why)).toBeVisible();
      await expect(benPoll.getByRole('radio')).toHaveCount(0);
      await expect(annaPoll.getByTestId('poll-footer')).toContainText('1 vote', { timeout: 30_000 });
    } finally {
      await deleteAccounts([anna, ben]);
    }
  });
});
