import { ContractProblem } from '@/shared/api/tasks';
import type { KeyCall, KeySender } from '../model/keyRequests';
import type { E2eeSync } from '../model/syncTypes';

type Json = Record<string, unknown>;
type SignedObject = Json & { signatures?: Record<string, Record<string, string>> };
type ToDeviceEvent = { sender: string; type: string; content: Json };

const deviceKey = (userId: string, deviceId: string) => `${userId}|${deviceId}`;
const SYNC_PAGE = 100;

function mergeSignatures(target: SignedObject, source: SignedObject) {
  const merged = { ...(target.signatures ?? {}) };
  for (const [signer, keys] of Object.entries(source.signatures ?? {})) {
    merged[signer] = { ...(merged[signer] ?? {}), ...keys };
  }
  target.signatures = merged;
}

export const problem = (status: number, code: string) => new ContractProblem(status, { status, code });

export class FakeKeyServer {
  readonly calls: KeyCall[] = [];
  readonly accountData = new Map<string, Map<string, Json>>();
  readonly backups = new Map<string, { version: string; algorithm: string; auth_data: Json }>();
  readonly grants = new Set<string>();
  readonly weakGrants = new Set<string>();
  syncPageSize = SYNC_PAGE;
  private readonly devices = new Map<string, Map<string, SignedObject>>();
  private readonly oneTimeKeys = new Map<string, Map<string, Json>>();
  private readonly fallbackKeys = new Map<string, Map<string, Json>>();
  private readonly crossSigning = new Map<string, Record<string, SignedObject>>();
  private readonly inbox = new Map<string, ToDeviceEvent[]>();
  private readonly changes: string[] = [];
  private readonly confirmed = new Map<string, number>();
  private readonly backedUp = new Map<string, Map<string, Json>>();
  private nextVersion = 1;

  senderFor(userId: string, deviceId: string): KeySender {
    return async (call) => JSON.stringify(this.handle(userId, deviceId, call));
  }

  sync(userId: string, deviceId: string, since: string | null): E2eeSync {
    const key = deviceKey(userId, deviceId);
    const [changeFrom, delivered] = since ? since.split('.').map(Number) : [this.changes.length, 0];
    const events = this.inbox.get(key) ?? [];
    const acknowledged = delivered - (this.confirmed.get(key) ?? 0);
    if (acknowledged > 0) events.splice(0, acknowledged);
    this.confirmed.set(key, delivered);
    const page = events.slice(0, this.syncPageSize);
    const fallback = this.fallbackKeys.get(key) ?? new Map();
    return {
      next_batch: `${this.changes.length}.${delivered + page.length}`,
      to_device: { events: page as E2eeSync['to_device']['events'], more: events.length > page.length },
      device_lists: { changed: since ? [...new Set(this.changes.slice(changeFrom))] : [], left: [] },
      device_one_time_keys_count: this.countOneTimeKeys(key),
      device_unused_fallback_key_types: [...new Set([...fallback.keys()].map((id) => id.split(':')[0]))],
      user_id: userId,
      device_id: deviceId,
    };
  }

  deleteDevice(userId: string, deviceId: string) {
    this.devices.get(userId)?.delete(deviceId);
    this.changes.push(userId);
  }

  oneTimeKeyCount(userId: string, deviceId: string) {
    return this.oneTimeKeys.get(deviceKey(userId, deviceId))?.size ?? 0;
  }

  signingKeys(userId: string) {
    return this.crossSigning.get(userId) ?? {};
  }

  pending(userId: string, deviceId: string) {
    return this.inbox.get(deviceKey(userId, deviceId))?.length ?? 0;
  }

  queueToDevice(senderId: string, userId: string, deviceId: string, type: string, content: Json) {
    const key = deviceKey(userId, deviceId);
    this.inbox.set(key, [...(this.inbox.get(key) ?? []), { sender: senderId, type, content }]);
  }

  reauth(deviceId: string, strong = true) {
    this.grants.add(deviceId);
    if (strong) this.weakGrants.delete(deviceId);
    else this.weakGrants.add(deviceId);
  }

  private needStrongGrant(deviceId: string) {
    if (!this.grants.has(deviceId)) throw problem(403, 'reauth_required');
    if (this.weakGrants.has(deviceId)) throw problem(403, 'strong_reauth_required');
  }

  putAccountData(userId: string, deviceId: string, type: string, content: Json) {
    const stored = this.accountData.get(userId) ?? new Map<string, Json>();
    if (stored.has(type) && !this.grants.has(deviceId)) throw problem(403, 'reauth_required');
    stored.set(type, content);
    this.accountData.set(userId, stored);
  }

  getAccountData(userId: string, type: string) {
    return this.accountData.get(userId)?.get(type) ?? null;
  }

  createBackup(userId: string, deviceId: string, algorithm: string, authData: Json) {
    if (this.backups.has(userId)) this.needStrongGrant(deviceId);
    const version = String(this.nextVersion++);
    this.backups.set(userId, { version, algorithm, auth_data: authData });
    return version;
  }

  backupKeys(userId: string, version: string) {
    const rooms: Record<string, { sessions: Record<string, Json> }> = {};
    for (const [id, data] of this.backedUp.get(`${userId}|${version}`) ?? []) {
      const [roomId, sessionId] = id.split('|');
      rooms[roomId] = rooms[roomId] ?? { sessions: {} };
      rooms[roomId].sessions[sessionId] = data;
    }
    return { rooms };
  }

  private storeBackupKeys(userId: string, version: string, body: Json): Json {
    if (this.backups.get(userId)?.version !== version) throw problem(409, 'conflict');
    const stored = this.backedUp.get(`${userId}|${version}`) ?? new Map<string, Json>();
    for (const [roomId, room] of Object.entries((body.rooms as Record<string, { sessions: Record<string, Json> }>) ?? {})) {
      for (const [sessionId, data] of Object.entries(room.sessions)) stored.set(`${roomId}|${sessionId}`, data);
    }
    this.backedUp.set(`${userId}|${version}`, stored);
    return { count: stored.size, etag: String(stored.size) };
  }

  private handle(userId: string, deviceId: string, call: KeyCall): Json {
    this.calls.push(call);
    const body = JSON.parse(call.body) as Json;
    switch (call.kind) {
      case 'keys-upload': return this.upload(userId, deviceId, body);
      case 'keys-query': return this.query(userId, body);
      case 'keys-claim': return this.claim(body);
      case 'signing-keys-upload': return this.uploadSigningKeys(userId, deviceId, body);
      case 'signatures-upload': return this.uploadSignatures(body);
      case 'to-device': return this.toDevice(userId, call.eventType, body);
      case 'backup-keys': return this.storeBackupKeys(userId, call.version, body);
    }
  }

  private upload(userId: string, deviceId: string, body: Json): Json {
    const key = deviceKey(userId, deviceId);
    const deviceKeys = body.device_keys as SignedObject | undefined;
    if (deviceKeys) {
      if (deviceKeys.user_id !== userId || deviceKeys.device_id !== deviceId) {
        throw new Error('device keys belong to another user or device');
      }
      const userDevices = this.devices.get(userId) ?? new Map<string, SignedObject>();
      const stored = userDevices.get(deviceId);
      if (stored && JSON.stringify(stored.keys) !== JSON.stringify(deviceKeys.keys)) throw problem(409, 'conflict');
      userDevices.set(deviceId, deviceKeys);
      this.devices.set(userId, userDevices);
      this.changes.push(userId);
    }
    const store = this.oneTimeKeys.get(key) ?? new Map<string, Json>();
    for (const [id, value] of Object.entries((body.one_time_keys as Json | undefined) ?? {})) {
      if (!id.startsWith('signed_curve25519:')) throw new Error(`unsupported one-time key ${id}`);
      store.set(id, value as Json);
    }
    this.oneTimeKeys.set(key, store);
    const fallback = Object.entries((body.fallback_keys as Json | undefined) ?? {});
    if (fallback.length > 1) throw new Error('only one fallback key is stored');
    if (fallback.length === 1) this.fallbackKeys.set(key, new Map(fallback as [string, Json][]));
    return { one_time_key_counts: this.countOneTimeKeys(key) };
  }

  private countOneTimeKeys(key: string) {
    const counts: Record<string, number> = {};
    for (const id of this.oneTimeKeys.get(key)?.keys() ?? []) {
      const algorithm = id.split(':')[0];
      counts[algorithm] = (counts[algorithm] ?? 0) + 1;
    }
    return counts;
  }

  private query(callerId: string, body: Json): Json {
    const wanted = (body.device_keys as Record<string, string[]>) ?? {};
    const deviceKeys: Record<string, Record<string, SignedObject>> = {};
    const masterKeys: Record<string, SignedObject> = {};
    const selfSigningKeys: Record<string, SignedObject> = {};
    const userSigningKeys: Record<string, SignedObject> = {};
    for (const [userId, deviceIds] of Object.entries(wanted)) {
      const userDevices = this.devices.get(userId) ?? new Map();
      deviceKeys[userId] = {};
      for (const [id, keys] of userDevices) {
        if (deviceIds.length === 0 || deviceIds.includes(id)) deviceKeys[userId][id] = keys;
      }
      const signing = this.crossSigning.get(userId);
      if (signing?.master) masterKeys[userId] = signing.master;
      if (signing?.self_signing) selfSigningKeys[userId] = signing.self_signing;
      if (signing?.user_signing && userId === callerId) userSigningKeys[userId] = signing.user_signing;
    }
    return { device_keys: deviceKeys, master_keys: masterKeys, self_signing_keys: selfSigningKeys, user_signing_keys: userSigningKeys, failures: {} };
  }

  private claim(body: Json): Json {
    const wanted = (body.one_time_keys as Record<string, Record<string, string>>) ?? {};
    const claimed: Record<string, Record<string, Json>> = {};
    for (const [userId, deviceAlgorithms] of Object.entries(wanted)) {
      for (const [deviceId, algorithm] of Object.entries(deviceAlgorithms)) {
        const key = deviceKey(userId, deviceId);
        const pool = this.oneTimeKeys.get(key);
        const fromPool = [...(pool?.keys() ?? [])].find((id) => id.startsWith(`${algorithm}:`));
        let found: [string, Json] | undefined;
        if (fromPool && pool) {
          found = [fromPool, pool.get(fromPool) as Json];
          pool.delete(fromPool);
        } else {
          found = [...(this.fallbackKeys.get(key)?.entries() ?? [])].find(([id]) => id.startsWith(`${algorithm}:`));
        }
        if (!found) continue;
        claimed[userId] = claimed[userId] ?? {};
        claimed[userId][deviceId] = { [found[0]]: found[1] };
      }
    }
    return { one_time_keys: claimed, failures: {} };
  }

  private uploadSigningKeys(userId: string, deviceId: string, body: Json): Json {
    const current = this.crossSigning.get(userId) ?? {};
    if (current.master) this.needStrongGrant(deviceId);
    for (const [field, usage] of [['master_key', 'master'], ['self_signing_key', 'self_signing'], ['user_signing_key', 'user_signing']] as const) {
      const value = body[field] as SignedObject | undefined;
      if (!value) continue;
      if (value.user_id !== userId) throw new Error('cross-signing key belongs to another user');
      current[usage] = value;
    }
    this.crossSigning.set(userId, current);
    this.changes.push(userId);
    return {};
  }

  private uploadSignatures(body: Json): Json {
    for (const [userId, targets] of Object.entries(body as Record<string, Record<string, SignedObject>>)) {
      for (const [targetId, signed] of Object.entries(targets)) {
        const device = this.devices.get(userId)?.get(targetId);
        if (device) {
          mergeSignatures(device, signed);
          continue;
        }
        const master = this.crossSigning.get(userId)?.master;
        const masterId = master && Object.values((master.keys as Record<string, string>) ?? {})[0];
        if (master && masterId === targetId) mergeSignatures(master, signed);
      }
      this.changes.push(userId);
    }
    return { failures: {} };
  }

  private toDevice(senderId: string, eventType: string, body: Json): Json {
    const messages = (body.messages as Record<string, Record<string, Json>>) ?? {};
    for (const [userId, deviceContents] of Object.entries(messages)) {
      for (const [deviceId, content] of Object.entries(deviceContents)) {
        const targets = deviceId === '*' ? [...(this.devices.get(userId)?.keys() ?? [])] : [deviceId];
        for (const target of targets) this.queueToDevice(senderId, userId, target, eventType, content);
      }
    }
    return {};
  }
}
