import { describe, expect, it, vi } from 'vitest';
import { bytesOfQr } from '../test/qrBytes';
import { ownDevices, stageOf, useVerificationFlows, viewIn, WAIT } from '../test/verificationHarness';
import { readProtection } from './setup';
import type { VerificationFlow } from './verificationFlow';

type Pair = Awaited<ReturnType<typeof ownDevices>>;

const requestedAndShown = async ({ oldFlow, newFlow, pump }: Pair) => {
  const id = await newFlow.verifyThisDevice();
  await vi.waitFor(() => { pump(); expect(stageOf(oldFlow, id)).toBe('requested'); }, WAIT);
  await oldFlow.accept(id);
  await vi.waitFor(() => {
    pump();
    expect(viewIn(oldFlow, id)).toMatchObject({ stage: 'qr-show', canShowQr: true, canScanQr: true });
    expect(viewIn(newFlow, id)).toMatchObject({ stage: 'ready', canShowQr: true, canScanQr: true, qrCode: null });
  }, WAIT);
  return id;
};

const stages = (pair: Pair, id: string) => [stageOf(pair.newFlow, id), stageOf(pair.oldFlow, id)];

const nothingShared = async ({ fresh }: Pair) => {
  expect(await fresh.runtime.use((engine) => engine.ownDeviceVerified())).toBe(false);
  expect(await fresh.runtime.use((engine) => engine.inboxBackupKeys())).toEqual([]);
};

const scanned = async (pair: Pair, id: string, scanner: VerificationFlow, shower: VerificationFlow) => {
  await scanner.scanQrCode(id, bytesOfQr(viewIn(shower, id)?.qrCode));
  await vi.waitFor(() => {
    pair.pump();
    expect([stageOf(scanner, id), stageOf(shower, id)]).toEqual(['qr-scanned', 'qr-confirm']);
  }, WAIT);
  await nothingShared(pair);
};

const protectedOnNewDevice = async ({ fresh, newFlow, pump }: Pair) => {
  await vi.waitFor(async () => {
    pump();
    await newFlow.refresh();
    expect(await readProtection({ runtime: fresh.runtime, api: fresh.api })).toBe('on');
  }, WAIT);
  expect(await fresh.runtime.use((engine) => engine.ownDeviceVerified())).toBe(true);
};

describe('verifying a new own device with a QR code', () => {
  const flowOf = useVerificationFlows();

  it('the trusted device shows, the new one scans, and secrets go out only after the confirm', async () => {
    const pair = await ownDevices(flowOf);
    const id = await requestedAndShown(pair);
    await scanned(pair, id, pair.newFlow, pair.oldFlow);

    await pair.oldFlow.answerQrScanned(id, true);
    await vi.waitFor(() => { pair.pump(); expect(stages(pair, id)).toEqual(['done', 'done']); }, WAIT);
    await protectedOnNewDevice(pair);
  }, 60_000);

  it('the new device shows when it cannot scan, and the trusted device scans', async () => {
    const pair = await ownDevices(flowOf);
    const id = await requestedAndShown(pair);
    await pair.newFlow.showQrCode(id);
    expect(viewIn(pair.newFlow, id)?.stage).toBe('qr-show');
    await scanned(pair, id, pair.oldFlow, pair.newFlow);

    await pair.newFlow.answerQrScanned(id, true);
    await vi.waitFor(() => { pair.pump(); expect(stages(pair, id)).toEqual(['done', 'done']); }, WAIT);
    await protectedOnNewDevice(pair);
  }, 60_000);

  it('lets a new device that showed its code first still compare emoji', async () => {
    const pair = await ownDevices(flowOf);
    const id = await requestedAndShown(pair);
    await pair.newFlow.showQrCode(id);
    await pair.newFlow.useEmoji(id);
    await vi.waitFor(() => { pair.pump(); expect(stages(pair, id)).toEqual(['emoji', 'emoji']); }, WAIT);
  }, 60_000);

  it('stops with nothing shared when the scan is not confirmed', async () => {
    const pair = await ownDevices(flowOf);
    const id = await requestedAndShown(pair);
    await scanned(pair, id, pair.newFlow, pair.oldFlow);

    await pair.oldFlow.answerQrScanned(id, false);
    await vi.waitFor(() => { pair.pump(); expect(stages(pair, id)).toEqual(['cancelled', 'cancelled']); }, WAIT);
    expect(viewIn(pair.oldFlow, id)).toMatchObject({ cancelCode: 'm.key_mismatch', cancelledByUs: true });
    expect(viewIn(pair.newFlow, id)).toMatchObject({ cancelCode: 'm.key_mismatch', cancelledByUs: false });
    await nothingShared(pair);
  }, 60_000);

  it('never verifies with random bytes or a code from another account and flow, and goes on scanning', async () => {
    const pair = await ownDevices(flowOf);
    const other = await ownDevices(flowOf);
    const id = await requestedAndShown(pair);
    const otherId = await requestedAndShown(other);

    await expect(pair.newFlow.scanQrCode(id, crypto.getRandomValues(new Uint8Array(120)))).rejects.toThrow();
    await expect(pair.newFlow.scanQrCode(id, bytesOfQr(viewIn(other.oldFlow, otherId)?.qrCode))).rejects.toThrow();
    pair.pump();
    expect(stageOf(pair.newFlow, id)).toBe('ready');
    await nothingShared(pair);

    await scanned(pair, id, pair.newFlow, pair.oldFlow);
  }, 60_000);

  it('keeps the open request when the new device asks again, so the trusted device still shows its code', async () => {
    const pair = await ownDevices(flowOf);
    const id = await requestedAndShown(pair);

    expect(await pair.newFlow.verifyThisDevice()).toBe(id);
    await pair.newFlow.refresh();
    expect(stages(pair, id)).toEqual(['ready', 'qr-show']);
    await scanned(pair, id, pair.newFlow, pair.oldFlow);
    await pair.oldFlow.answerQrScanned(id, true);
    await vi.waitFor(() => { pair.pump(); expect(stages(pair, id)).toEqual(['done', 'done']); }, WAIT);
  }, 60_000);

  it('starts a new request after the first was cancelled, and the trusted device shows a code for it', async () => {
    const pair = await ownDevices(flowOf);
    const first = await requestedAndShown(pair);
    await pair.newFlow.cancel(first);
    await vi.waitFor(() => { pair.pump(); expect(stages(pair, first)).toEqual(['cancelled', 'cancelled']); }, WAIT);

    const second = await requestedAndShown(pair);
    expect(second).not.toBe(first);
  }, 60_000);

  it('leaves a device that only signed in, for example by QR sign-in, unverified and without secrets', async () => {
    const pair = await ownDevices(flowOf);
    for (let round = 0; round < 3; round += 1) {
      pair.pump();
      await pair.newFlow.refresh();
    }
    await nothingShared(pair);
    expect(await readProtection({ runtime: pair.fresh.runtime, api: pair.fresh.api })).toBe('other-device');
  }, 60_000);
});
