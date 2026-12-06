import { expect, test, type Page } from '@playwright/test';
import { bubble, callApi, callApiStatus, deleteAccounts, notDecrypted, signedUp, turnOnHistoryProtection, typeAndSend, type HistoryItem, type Person } from './e2ee';
import { allowGroupInvites, openChatFromList } from './helpers';

const GROUPS_API = '2.1.0-alpha.74';

const alphaOf = (version: string) => Number(version.match(/alpha\.(\d+)/)?.[1] ?? Number.POSITIVE_INFINITY);
const hasEncryptedGroups = (version: string) => (version.startsWith('2.1.0-') ? alphaOf(version) >= alphaOf(GROUPS_API) : version > '2.1.0');

const createEncryptedGroup = async (owner: Person, name: string, members: Person[]) => {
  await owner.page.getByRole('button', { name: /^New chat/ }).first().click();
  await owner.page.getByRole('menuitem', { name: /New group/ }).click();
  const dialog = owner.page.getByTestId('group-create');
  await dialog.getByPlaceholder('Name your group').fill(name);
  const type = dialog.getByTestId('group-type');
  await expect(type.getByRole('radio').first()).toBeChecked({ timeout: 30_000 });
  for (const member of members) {
    await dialog.getByPlaceholder('Search by name or @username').fill(member.user.username);
    await dialog.getByRole('checkbox', { name: new RegExp(member.user.username) }).click({ timeout: 30_000 });
  }
  await dialog.getByRole('button', { name: 'Create group', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
};

const sendAndRead = async (sender: Page, readers: Page[], text: string) => {
  await typeAndSend(sender, text);
  await expect(bubble(sender, text).last()).toBeVisible({ timeout: 30_000 });
  for (const reader of readers) await expect(bubble(reader, text).last()).toBeVisible({ timeout: 45_000 });
};

test('three people chat in an encrypted group, one leaves and the other two keep chatting', async ({ browser, request }) => {
  test.skip(process.env.E2E_E2EE !== '1', 'Needs a backend with end-to-end encryption (E2E_E2EE=1)');
  const meta = await (await request.get(`${process.env.E2E_API_URL}/meta`)).json() as { api_version: string };
  test.skip(!hasEncryptedGroups(meta.api_version), `Backend contract ${meta.api_version} is older than ${GROUPS_API}`);
  test.setTimeout(360_000);
  const run = Date.now().toString(36);
  const name = `Secret club ${run}`;
  const anna = await signedUp(browser, 'e2ee_anna');
  const ben = await signedUp(browser, 'e2ee_ben');
  const cara = await signedUp(browser, 'e2ee_cara');
  try {
    for (const person of [anna, ben, cara]) await turnOnHistoryProtection(person.page, person.user);
    for (const person of [ben, cara]) await allowGroupInvites(person.page);
    await createEncryptedGroup(anna, name, [ben, cara]);
    const groups = await callApi<{ items: { id: string; type: string; name: string; encrypted_since?: string | null }[] }>(anna.page, '/chats');
    const group = groups.items.find((item) => item.name === name);
    expect(group?.encrypted_since, 'group created encrypted').toBeTruthy();
    const chatId = group!.id;

    await openChatFromList(anna.page, name);
    await openChatFromList(ben.page, name);
    await openChatFromList(cara.page, name);
    await sendAndRead(anna.page, [ben.page, cara.page], `hello all ${run}`);
    await sendAndRead(cara.page, [anna.page, ben.page], `Cara says hi ${run}`);

    const history = await callApi<{ items: HistoryItem[] }>(anna.page, `/chats/${chatId}/messages?limit=50`);
    const sent = history.items.filter((item) => item.encrypted);
    expect(sent.length).toBeGreaterThanOrEqual(2);
    expect(sent.every((item) => item.content === null)).toBe(true);
    expect(JSON.stringify(history.items)).not.toContain(`hello all ${run}`);

    expect((await callApiStatus(cara.page, `/groups/${chatId}/leave`, 'POST', {})).status).toBeLessThan(300);
    await sendAndRead(anna.page, [ben.page], `after Cara left ${run}`);
    await sendAndRead(ben.page, [anna.page], `Ben still here ${run}`);
    await expect(bubble(anna.page, `hello all ${run}`).last()).not.toContainText(notDecrypted);

    const memberIds = await callApi<{ user_ids: string[] }>(anna.page, `/groups/${chatId}/member-ids`);
    const caraId = (await callApi<{ id: string }>(cara.page, '/me')).id;
    expect(memberIds.user_ids).not.toContain(String(caraId));
    expect((await callApiStatus(cara.page, `/chats/${chatId}/messages?limit=5`, 'GET', undefined)).status).toBeGreaterThanOrEqual(400);
  } finally {
    await deleteAccounts([anna, ben, cara]);
    await Promise.all([anna, ben, cara].map((person) => person.context.close()));
  }
});
