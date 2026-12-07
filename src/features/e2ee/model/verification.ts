import { DeviceId, DeviceLists, QrCodeScan, UserId, VerificationRequestPhase } from '@matrix-org/matrix-sdk-crypto-wasm';
import type { OlmMachine, OutgoingVerificationRequest } from '@matrix-org/matrix-sdk-crypto-wasm';
import { toKeyRequest, type KeyRequest, type OutgoingKeyRequest } from './keyRequests';
import { idOf, qrOf, SAS_AND_QR, SAS_ONLY, sasOf, viewOf, waiting, type VerificationStage, type VerificationView } from './verificationView';

export type { VerificationStage, VerificationView } from './verificationView';

export type ContactTrust = 'unknown' | 'unverified' | 'verified' | 'changed' | 'verified-changed';

export interface Verifications {
  verifications(): Promise<VerificationView[]>;
  requestOwnVerification(): Promise<{ id: string; requests: KeyRequest[] }>;
  hasOtherOwnDevice(): Promise<boolean>;
  requestUserVerification(userId: string): Promise<{ ids: string[]; requests: KeyRequest[] }>;
  acceptVerification(id: string): Promise<KeyRequest[]>;
  confirmEmoji(id: string): Promise<KeyRequest[]>;
  startEmoji(id: string): Promise<KeyRequest[]>;
  showQrCode(id: string): Promise<void>;
  scanQrCode(id: string, bytes: Uint8Array): Promise<KeyRequest[]>;
  answerQrScanned(id: string, matched: boolean): Promise<KeyRequest[]>;
  cancelVerification(id: string): Promise<KeyRequest[]>;
  advanceVerifications(): Promise<KeyRequest[]>;
  ownDeviceVerified(): Promise<boolean>;
  crossSignThisDevice(): Promise<KeyRequest[]>;
  inboxBackupKeys(): Promise<string[]>;
  clearBackupInbox(): Promise<void>;
  replayHeldRequests(): Promise<number>;
  contactTrust(userId: string): Promise<ContactTrust>;
  approveIdentity(userId: string): Promise<void>;
}

const QR_MISMATCH = 'm.key_mismatch';
const BACKUP_SECRET = 'm.megolm_backup.v1';
const VERIFICATION_EVENT = 'm.key.verification.';
const REQUEST_EVENT = 'm.key.verification.request';
const REQUEST_LIFETIME = 10 * 60 * 1000;

interface ToDevice {
  type?: unknown;
  sender?: unknown;
  content?: { from_device?: unknown; timestamp?: unknown };
}

const requestFrom = (event: ToDevice) => (event.type === REQUEST_EVENT && typeof event.sender === 'string' && typeof event.content?.from_device === 'string'
  ? { userId: event.sender, deviceId: event.content.from_device }
  : null);

const fresh = (event: ToDevice) => typeof event.content?.timestamp !== 'number' || Date.now() - event.content.timestamp < REQUEST_LIFETIME;

const sent = (outgoing: (OutgoingVerificationRequest | undefined)[]) => outgoing
  .map((request) => (request ? toKeyRequest(request as OutgoingKeyRequest) : null))
  .filter((request): request is KeyRequest => request !== null);

export const createVerifications = (machine: OlmMachine) => {
  const watched = new Set<string>();
  const lastSeen = new Map<string, VerificationView>();
  const KEEP_FINISHED = 20;

  const all = () => [...new Set([machine.userId.toString(), ...watched])].flatMap((userId) => machine.getVerificationRequests(new UserId(userId)));

  const find = (id: string) => {
    const split = id.indexOf('|');
    const request = split > 0 ? machine.getVerificationRequest(new UserId(id.slice(0, split)), id.slice(split + 1)) : undefined;
    if (!request) throw new Error('this verification is no longer known');
    return request;
  };

  let held: ToDevice[] = [];
  let keyCounts = new Map<string, number>();
  let fallbackKeyTypes = new Set<string>();
  const noteKeyCounts = (counts: Map<string, number>, fallback: Set<string>) => {
    keyCounts = counts;
    fallbackKeyTypes = fallback;
  };
  let secretsRequested = false;

  const knownDevice = async (userId: string, deviceId: string) => {
    const found = await machine.getDevice(new UserId(userId), new DeviceId(deviceId));
    found?.free();
    return !!found;
  };

  const screenToDevice = async <T,>(events: T[]) => {
    const passed: T[] = [];
    for (const event of events) {
      const from = requestFrom(event as ToDevice);
      if (from && !await knownDevice(from.userId, from.deviceId)) held.push(event as ToDevice);
      else passed.push(event);
    }
    return passed;
  };

  const outcomeOf = async (view: VerificationView): Promise<VerificationStage> => {
    if (!view.own) {
      const identity = await machine.getIdentity(new UserId(view.userId));
      const verified = !!identity && !('trustsOurOwnDevice' in identity) && identity.isVerified();
      identity?.free();
      return verified ? 'done' : 'cancelled';
    }
    const device = view.deviceId ? await machine.getDevice(machine.userId, new DeviceId(view.deviceId)) : undefined;
    const verified = !!device?.isVerified();
    device?.free();
    return verified ? 'done' : 'cancelled';
  };

  const noteToDevice = (rawEvents: string[]) => {
    for (const raw of rawEvents) {
      try {
        const event = JSON.parse(raw) as { type?: unknown; sender?: unknown };
        if (typeof event.type === 'string' && event.type.startsWith(VERIFICATION_EVENT) && typeof event.sender === 'string') watched.add(event.sender);
      } catch {
        continue;
      }
    }
  };

  const verifications: Verifications = {
    async verifications() {
      const current = all().map(viewOf);
      const ids = new Set(current.map((view) => view.id));
      const vanished = [...lastSeen.values()].filter((view) => !ids.has(view.id));
      for (const view of vanished) {
        if (view.stage === 'done' || view.stage === 'cancelled') continue;
        lastSeen.set(view.id, { ...view, stage: await outcomeOf(view), emoji: null, qrCode: null });
      }
      for (const view of current) lastSeen.set(view.id, view);
      while (lastSeen.size > KEEP_FINISHED + current.length) lastSeen.delete(lastSeen.keys().next().value as string);
      return [...current, ...[...lastSeen.values()].filter((view) => !ids.has(view.id))];
    },
    async requestOwnVerification() {
      const open = all().find((request) => request.isSelfVerification() && request.weStarted() && !request.isCancelled() && !request.isDone());
      if (open) return { id: idOf(open), requests: [] };
      const identity = await machine.getIdentity(machine.userId);
      if (!identity || !('trustsOurOwnDevice' in identity)) throw new Error('this account has no cross-signing identity yet');
      const [request, outgoing] = await identity.requestVerification(SAS_AND_QR);
      return { id: idOf(request), requests: sent([outgoing]) };
    },
    async hasOtherOwnDevice() {
      const devices = await machine.getUserDevices(new UserId(machine.userId.toString()));
      const own = machine.deviceId.toString();
      return devices.devices().some((device) => device.deviceId.toString() !== own && device.isCrossSignedByOwner() && !device.isDeleted());
    },
    async requestUserVerification(userId) {
      watched.add(userId);
      const devices = await machine.getUserDevices(new UserId(userId));
      const signed = devices.devices().filter((device) => device.isCrossSignedByOwner() && !device.isDeleted());
      const started = signed.map((device) => device.requestVerification(SAS_ONLY));
      return { ids: started.map(([request]) => idOf(request)), requests: sent(started.map(([, outgoing]) => outgoing)) };
    },
    async acceptVerification(id) {
      const request = find(id);
      return sent([request.acceptWithMethods(request.isSelfVerification() ? SAS_AND_QR : SAS_ONLY)]);
    },
    async confirmEmoji(id) {
      const sas = sasOf(find(id));
      if (!sas?.canBePresented()) throw new Error('the emoji are not ready');
      return sent(await sas.confirm());
    },
    async startEmoji(id) {
      const started = await find(id).startSas();
      return sent([started?.[1]]);
    },
    async showQrCode(id) {
      const request = find(id);
      if (!qrOf(request)) (await request.generateQrCode())?.free();
    },
    async scanQrCode(id, bytes) {
      const qr = await find(id).scanQrCode(QrCodeScan.fromBytes(new Uint8ClampedArray(bytes)));
      return sent([qr.reciprocate()]);
    },
    async answerQrScanned(id, matched) {
      const qr = qrOf(find(id));
      if (!qr?.hasBeenScanned()) throw new Error('the code has not been scanned');
      return sent([matched ? qr.confirmScanning() : qr.cancelWithCode(QR_MISMATCH)]);
    },
    async cancelVerification(id) {
      const request = find(id);
      const flow = sasOf(request) ?? qrOf(request);
      return sent([flow && !flow.isDone() && !flow.isCancelled() ? flow.cancel() : request.cancel()]);
    },
    async advanceVerifications() {
      const outgoing: (OutgoingVerificationRequest | undefined)[] = [];
      const requests = all();
      const answered = new Set(requests
        .filter((request) => request.weStarted() && !request.isSelfVerification() && !request.isCancelled() && !waiting(request))
        .map((request) => request.otherUserId.toString()));
      for (const request of requests) {
        if (answered.has(request.otherUserId.toString()) && request.weStarted() && request.phase() === VerificationRequestPhase.Requested) {
          outgoing.push(request.cancel());
          continue;
        }
        if (request.isCancelled() || request.isDone()) continue;
        const sas = sasOf(request);
        const ready = !sas && !qrOf(request) && request.phase() === VerificationRequestPhase.Ready;
        const { canShowQr, canScanQr } = ready ? viewOf(request) : { canShowQr: false, canScanQr: false };
        if (ready && !request.weStarted() && canShowQr) {
          (await request.generateQrCode())?.free();
        } else if (ready && request.weStarted() && !canShowQr && !canScanQr) {
          const started = await request.startSas();
          if (started) outgoing.push(started[1]);
        } else if (sas && !sas.hasBeenAccepted() && !sas.isCancelled() && !waiting(request)) {
          outgoing.push(sas.accept());
        }
      }
      if (!secretsRequested && await verifications.ownDeviceVerified()) {
        secretsRequested = true;
        await machine.requestMissingSecretsIfNeeded();
      }
      return sent(outgoing);
    },
    async ownDeviceVerified() {
      const own = await machine.getDevice(machine.userId, machine.deviceId);
      try {
        return !!own?.isCrossSignedByOwner();
      } finally {
        own?.free();
      }
    },
    async crossSignThisDevice() {
      const own = await machine.getDevice(machine.userId, machine.deviceId);
      if (!own) return [];
      try {
        const request = toKeyRequest(await own.verify());
        return request ? [request] : [];
      } finally {
        own.free();
      }
    },
    async inboxBackupKeys() {
      return [...await machine.getSecretsFromInbox(BACKUP_SECRET)];
    },
    async clearBackupInbox() {
      await machine.deleteSecretsFromInbox(BACKUP_SECRET);
    },
    async contactTrust(userId) {
      const identity = await machine.getIdentity(new UserId(userId));
      if (!identity || 'trustsOurOwnDevice' in identity) return 'unknown';
      try {
        if (identity.hasVerificationViolation()) return 'verified-changed';
        if (identity.identityNeedsUserApproval()) return 'changed';
        return identity.isVerified() ? 'verified' : 'unverified';
      } finally {
        identity.free();
      }
    },
    async approveIdentity(userId) {
      const identity = await machine.getIdentity(new UserId(userId));
      if (!identity || 'trustsOurOwnDevice' in identity) return;
      try {
        if (identity.hasVerificationViolation()) await identity.withdrawVerification();
        if (identity.identityNeedsUserApproval()) await identity.pinCurrentMasterKey();
      } finally {
        identity.free();
      }
    },
    async replayHeldRequests() {
      const waiting = held.filter(fresh);
      held = [];
      const ready: ToDevice[] = [];
      for (const event of waiting) {
        const from = requestFrom(event);
        if (from && await knownDevice(from.userId, from.deviceId)) ready.push(event);
        else held.push(event);
      }
      if (!ready.length) return 0;
      const processed = await machine.receiveSyncChanges(JSON.stringify(ready), new DeviceLists(), keyCounts, fallbackKeyTypes);
      noteToDevice(processed.map((event) => event.rawEvent));
      return processed.length;
    },
  };
  return { ...verifications, noteToDevice, noteKeyCounts, screenToDevice };
};
