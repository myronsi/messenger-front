import type { CallRecord } from './api';

export const DESKTOP_SHARE_MS = 2_000;
export const TO_DEVICE_P95_MS = 300;

export const percentile = (values: number[], p: number) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
};

export interface SendTimes {
  sender: string;
  sessionId: string;
  rotated: boolean | null;
  memberIdsMs: number;
  sealMs: number;
  messageMs: number;
  totalMs: number;
  decryptMs: number | null;
}

export interface SendNumbers extends SendTimes {
  devices: number;
  toDeviceRequests: number;
  toDeviceBytes: number;
  toDeviceMs: number[];
  claims: number;
  queries: number;
  networkMs: number;
  cryptoMs: number;
  retries: number;
}

const SEAL_KINDS = new Set(['keys-query', 'keys-claim', 'to-device']);

export const coveredMs = (calls: CallRecord[]) => {
  let covered = 0;
  let until = -Infinity;
  for (const { at, ms } of [...calls].sort((a, b) => a.at - b.at)) {
    const end = at + ms;
    if (end <= until) continue;
    covered += end - Math.max(at, until);
    until = end;
  }
  return covered;
};

export const sendNumbers = (times: SendTimes, calls: CallRecord[]): SendNumbers => {
  const mine = calls.filter((call) => call.sender === times.sender);
  const toDevice = mine.filter((call) => call.kind === 'to-device');
  const networkMs = coveredMs(mine.filter((call) => SEAL_KINDS.has(call.kind)));
  return {
    ...times,
    devices: toDevice.reduce((sum, call) => sum + call.devices, 0),
    toDeviceRequests: toDevice.length,
    toDeviceBytes: toDevice.reduce((sum, call) => sum + call.bytesUp, 0),
    toDeviceMs: toDevice.map((call) => call.ms),
    claims: mine.filter((call) => call.kind === 'keys-claim').length,
    queries: mine.filter((call) => call.kind === 'keys-query').length,
    networkMs,
    cryptoMs: Math.max(0, times.sealMs - networkMs),
    retries: mine.reduce((sum, call) => sum + call.retries, 0),
  };
};

const ms = (value: number | null) => (value === null ? '–' : Math.round(value).toLocaleString('en-US'));
const kb = (bytes: number) => (bytes / 1024).toLocaleString('en-US', { maximumFractionDigits: 0 });

const table = (rows: SendNumbers[]) => [
  '| Sender | Devices (Olm encryptions) | To-device requests | KB sent | Claims | Send→ack ms | of it crypto ms | PUT /to-device ms, max | Recipient decrypt ms | New session |',
  '|---|---|---|---|---|---|---|---|---|---|',
  ...rows.map((row) => `| ${row.sender} | ${row.devices} | ${row.toDeviceRequests} | ${kb(row.toDeviceBytes)} | ${row.claims} | ${ms(row.totalMs)} | ${ms(row.cryptoMs)} | ${ms(row.toDeviceMs.length ? Math.max(...row.toDeviceMs) : null)} | ${ms(row.decryptMs)} | ${row.rotated === null ? '–' : row.rotated ? 'yes' : 'NO'} |`),
].join('\n');

export interface RunSummary {
  label: string;
  host: string;
  http?: string;
  startedAt: string;
  members: number;
  removed: string;
  removeMs: number;
  setupMs: number;
  first: SendNumbers[];
  afterLeave: SendNumbers[];
}

export const verdict = (summary: RunSummary) => {
  const totals = summary.afterLeave.map((row) => row.totalMs);
  const toDevice = summary.afterLeave.flatMap((row) => row.toDeviceMs);
  const worst = totals.length ? Math.max(...totals) : null;
  const toDeviceP95 = percentile(toDevice, 95);
  return {
    worstShareMs: worst,
    shareP95Ms: percentile(totals, 95),
    toDeviceP50Ms: percentile(toDevice, 50),
    toDeviceP95Ms: toDeviceP95,
    toDeviceMaxMs: toDevice.length ? Math.max(...toDevice) : null,
    sharePass: worst !== null && worst <= DESKTOP_SHARE_MS,
    toDevicePass: toDeviceP95 !== null && toDeviceP95 <= TO_DEVICE_P95_MS,
    allDecrypted: summary.afterLeave.every((row) => row.decryptMs !== null),
    allRotated: summary.afterLeave.every((row) => row.rotated === true),
    retries: summary.afterLeave.reduce((sum, row) => sum + row.retries, 0),
  };
};

const pass = (ok: boolean) => (ok ? 'pass' : 'FAIL');

export const markdown = (summary: RunSummary) => {
  const v = verdict(summary);
  return [
    `# E2EE load run "${summary.label}"`,
    '',
    `${summary.startedAt}, API host ${summary.host}${summary.http ? ` over HTTP/${summary.http}` : ''}. Group of ${summary.members} members before the leave, ${summary.afterLeave.length} senders. Sender setup took ${ms(summary.setupMs)} ms in all. The owner removed member ${summary.removed} in ${ms(summary.removeMs)} ms.`,
    '',
    '## H4, client side',
    '',
    `- Share after the leave, send to ack: worst ${ms(v.worstShareMs)} ms, p95 ${ms(v.shareP95Ms)} ms (pass mark ${DESKTOP_SHARE_MS.toLocaleString('en-US')} ms on a desktop): **${pass(v.sharePass)}**.`,
    `- PUT /to-device as this client saw it, network included: p50 ${ms(v.toDeviceP50Ms)} ms, p95 ${ms(v.toDeviceP95Ms)} ms, max ${ms(v.toDeviceMaxMs)} ms (pass mark p95 ${TO_DEVICE_P95_MS} ms, judged on the server's log): **${pass(v.toDevicePass)}**.`,
    `- Every message after the leave was decrypted by its recipient: **${v.allDecrypted ? 'yes' : 'NO'}**. Every sender used a new session after the leave: **${v.allRotated ? 'yes' : 'NO'}**. Requests answered 429 and sent again: ${v.retries}.`,
    '- Not measured here: the server log p95, inbox rows and drops, steal and CPU credits (host), the phone.',
    '- The app splits a one-time key claim into parts of at most 1,000 devices, because the server refuses more; the Claims column of the first share counts the parts.',
    '',
    '## Share after the leave',
    '',
    table(summary.afterLeave),
    '',
    '## First share (before the leave, with one-time key claims)',
    '',
    table(summary.first),
    '',
  ].join('\n');
};
