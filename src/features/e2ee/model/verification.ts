import { DeviceId, DeviceLists, Sas, UserId, VerificationMethod, VerificationRequestPhase } from '@matrix-org/matrix-sdk-crypto-wasm';
import type { OlmMachine, OutgoingVerificationRequest, VerificationRequest } from '@matrix-org/matrix-sdk-crypto-wasm';
import { toKeyRequest, type KeyRequest, type OutgoingKeyRequest } from './keyRequests';

export type ContactTrust = 'unknown' | 'unverified' | 'verified' | 'changed' | 'verified-changed';

export type VerificationStage = 'requested' | 'ready' | 'emoji' | 'confirmed' | 'done' | 'cancelled';

export interface VerificationView {
  id: string;
  userId: string;
  deviceId: string | null;
  own: boolean;
  weStarted: boolean;
  stage: VerificationStage;
  emoji: { symbol: string; description: string }[] | null;
  cancelCode: string | null;
}

export interface Verifications {
  verifications(): Promise<VerificationView[]>;
  requestOwnVerification(): Promise<{ id: string; requests: KeyRequest[] }>;
  requestUserVerification(userId: string): Promise<{ ids: string[]; requests: KeyRequest[] }>;
  acceptVerification(id: string): Promise<KeyRequest[]>;
  confirmEmoji(id: string): Promise<KeyRequest[]>;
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

const SAS = [VerificationMethod.SasV1];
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

const idOf = (request: VerificationRequest) => `${request.otherUserId.toString()}|${request.flowId}`;

const sasOf = (request: VerificationRequest) => {
  const verification = request.getVerification();
  return verification instanceof Sas ? verification : null;
};

const stageOf = (request: VerificationRequest, sas: Sas | null): VerificationStage => {
  if (request.isCancelled() || sas?.isCancelled()) return 'cancelled';
  if (request.isDone() || sas?.isDone()) return 'done';
  if (sas?.haveWeConfirmed()) return 'confirmed';
  if (sas?.canBePresented()) return 'emoji';
  return request.phase() === VerificationRequestPhase.Requested || request.phase() === VerificationRequestPhase.Created ? 'requested' : 'ready';
};

const viewOf = (request: VerificationRequest): VerificationView => {
  const sas = sasOf(request);
  const stage = stageOf(request, sas);
  const emoji = stage === 'emoji' ? sas?.emoji()?.map((item) => ({ symbol: item.symbol, description: item.description })) ?? null : null;
  return {
    id: idOf(request),
    userId: request.otherUserId.toString(),
    deviceId: request.otherDeviceId?.toString() ?? null,
    own: request.isSelfVerification(),
    weStarted: request.weStarted(),
    stage,
    emoji,
    cancelCode: request.cancelInfo?.cancelCode() ?? sas?.cancelInfo()?.cancelCode() ?? null,
  };
};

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
        lastSeen.set(view.id, { ...view, stage: await outcomeOf(view), emoji: null });
      }
      for (const view of current) lastSeen.set(view.id, view);
      while (lastSeen.size > KEEP_FINISHED + current.length) lastSeen.delete(lastSeen.keys().next().value as string);
      return [...current, ...[...lastSeen.values()].filter((view) => !ids.has(view.id))];
    },
    async requestOwnVerification() {
      const identity = await machine.getIdentity(machine.userId);
      if (!identity || !('trustsOurOwnDevice' in identity)) throw new Error('this account has no cross-signing identity yet');
      const [request, outgoing] = await identity.requestVerification(SAS);
      return { id: idOf(request), requests: sent([outgoing]) };
    },
    async requestUserVerification(userId) {
      watched.add(userId);
      const devices = await machine.getUserDevices(new UserId(userId));
      const signed = devices.devices().filter((device) => device.isCrossSignedByOwner() && !device.isDeleted());
      const started = signed.map((device) => device.requestVerification(SAS));
      return { ids: started.map(([request]) => idOf(request)), requests: sent(started.map(([, outgoing]) => outgoing)) };
    },
    async acceptVerification(id) {
      return sent([find(id).acceptWithMethods(SAS)]);
    },
    async confirmEmoji(id) {
      const sas = sasOf(find(id));
      if (!sas?.canBePresented()) throw new Error('the emoji are not ready');
      return sent(await sas.confirm());
    },
    async cancelVerification(id) {
      const request = find(id);
      const sas = sasOf(request);
      return sent([sas && !sas.isDone() && !sas.isCancelled() ? sas.cancel() : request.cancel()]);
    },
    async advanceVerifications() {
      const outgoing: (OutgoingVerificationRequest | undefined)[] = [];
      const requests = all();
      const waiting = (request: VerificationRequest) => [VerificationRequestPhase.Created, VerificationRequestPhase.Requested].includes(request.phase());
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
        if (!sas && request.weStarted() && request.phase() === VerificationRequestPhase.Ready) {
          const started = await request.startSas();
          if (started) outgoing.push(started[1]);
        } else if (sas && !sas.hasBeenAccepted() && !sas.isCancelled() && !request.weStarted()) {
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
        else if (identity.identityNeedsUserApproval()) await identity.pinCurrentMasterKey();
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
      const processed = await machine.receiveSyncChanges(JSON.stringify(ready), new DeviceLists(), new Map(), new Set());
      noteToDevice(processed.map((event) => event.rawEvent));
      return processed.length;
    },
  };
  return { ...verifications, noteToDevice, screenToDevice };
};
