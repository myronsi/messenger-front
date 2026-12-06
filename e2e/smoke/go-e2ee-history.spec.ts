import { expect, test, type Page } from '@playwright/test';
import { bubble, callApi, callApiStatus, deleteAccounts, notDecrypted, signedUp, turnOnHistoryProtection, typeAndSend } from './e2ee';
import { allowGroupInvites, openChatFromList } from './helpers';

const BUNDLES_API = '2.1.0-alpha.74';

const alphaOf = (version: string) => Number(version.match(/alpha\.(\d+)/)?.[1] ?? Number.POSITIVE_INFINITY);
const hasHistoryBundles = (version: string) => (version.startsWith('2.1.0-') ? alphaOf(version) >= alphaOf(BUNDLES_API) : version > '2.1.0');

const sendAndRead = async (sender: Page, readers: Page[], text: string) => {
  await typeAndSend(sender, text);
  await expect(bubble(sender, text).last()).toBeVisible({ timeout: 30_000 });
  for (const reader of readers) await expect(bubble(reader, text).last()).toBeVisible({ timeout: 45_000 });
};

test('a fourth person added to an encrypted group reads the messages sent before the join', async ({ browser, request }) => {
  test.skip(process.env.E2E_E2EE !== '1', 'Needs a backend with end-to-end encryption (E2E_E2EE=1)');
  const meta = await (await request.get(`${process.env.E2E_API_URL}/meta`)).json() as { api_version: string };
  test.skip(!hasHistoryBundles(meta.api_version), `Backend contract ${meta.api_version} is older than ${BUNDLES_API}`);
  test.setTimeout(420_000);
  const run = Date.now().toString(36);
  const name = `History club ${run}`;
  const people = await Promise.all(['e2ee_anna', 'e2ee_ben', 'e2ee_cara', 'e2ee_dara'].map((label) => signedUp(browser, label)));
  const [anna, ben, cara, dara] = people;
  try {
    for (const person of people) await turnOnHistoryProtection(person.page, person.user);
    for (const person of [ben, cara, dara]) await allowGroupInvites(person.page);
    const created = await callApi<{ id: string }>(anna.page, '/groups', 'POST', {
      name, encrypted: true, member_ids: await Promise.all([ben, cara].map(async (person) => (await callApi<{ id: string }>(person.page, '/me')).id)),
    });
    const chatId = created.id;

    for (const person of [anna, ben, cara]) await openChatFromList(person.page, name);
    await sendAndRead(anna.page, [ben.page, cara.page], `before Dara from Anna ${run}`);
    await sendAndRead(ben.page, [anna.page, cara.page], `before Dara from Ben ${run}`);

    const daraId = (await callApi<{ id: string }>(dara.page, '/me')).id;
    expect((await callApiStatus(anna.page, `/groups/${chatId}/participants`, 'POST', { user_id: daraId })).status).toBeLessThan(300);
    const lines = await callApi<{ items: { system_event?: { kind: string; invited_by?: string } | null }[] }>(anna.page, `/chats/${chatId}/messages?limit=20`);
    expect(lines.items.some((item) => item.system_event?.kind === 'member_added' && !!item.system_event.invited_by)).toBe(true);

    await openChatFromList(dara.page, name);
    for (const text of [`before Dara from Anna ${run}`, `before Dara from Ben ${run}`]) {
      await expect(bubble(dara.page, text).last()).toBeVisible({ timeout: 90_000 });
      await expect(bubble(dara.page, text).last()).not.toContainText(notDecrypted);
    }
    await expect(dara.page.getByTestId('history-loading')).toBeHidden({ timeout: 30_000 });
    await sendAndRead(dara.page, [anna.page, ben.page, cara.page], `Dara is in ${run}`);
  } finally {
    await deleteAccounts(people);
    await Promise.all(people.map((person) => person.context.close()));
  }
});
