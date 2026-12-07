import { expect } from '@playwright/test';
import { SWEEP_AFTER_MS, sweepSmokeAccounts, test } from './throwaways';

test.skip(process.env.E2E_SWEEP !== '1', 'Deletes leftover smoke_e2ee_* accounts on the target backend; run it with E2E_SWEEP=1, see e2e/smoke/README.md');

test('deletes the smoke_e2ee accounts that runs left behind more than two hours ago', async ({ throwaways }) => {
  test.setTimeout(600_000);
  const token = await throwaways.apiSession('e2ee_sweep');
  const results = await sweepSmokeAccounts(token, Date.now() - SWEEP_AFTER_MS);
  const deleted = results.filter(({ result }) => result === 'deleted').length;
  test.info().annotations.push({ type: 'swept', description: `${results.length} found, ${deleted} deleted` });
  expect(results.filter(({ result }) => !/^(deleted|absent)$/.test(result)), 'accounts the sweep could not delete').toEqual([]);
});
