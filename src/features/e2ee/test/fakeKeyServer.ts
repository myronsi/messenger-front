import { e2eePrefix, type KeyHttpRequest, type KeyTransport } from '../model/keyRequests';

type Json = Record<string, unknown>;
type SignedObject = Json & { signatures?: Record<string, Record<string, string>> };
type ToDeviceEvent = { sender: string; type: string; content: unknown };

export type SyncResponse = {
  next_batch: string;
  to_device: { events: ToDeviceEvent[] };
  device_lists: { changed: string[]; left: string[] };
  device_one_time_keys_count: Record<string, number>;
  device_unused_fallback_key_types: string[];
};

const deviceKey = (userId: string, deviceId: string) => `${userId}|${deviceId}`;

function mergeSignatures(target: SignedObject, source: SignedObject) {
  const merged = { ...(target.signatures ?? {}) };
  for (const [signer, keys] of Object.entries(source.signatures ?? {})) {
    merged[signer] = { ...(merged[signer] ?? {}), ...keys };
  }
  target.signatures = merged;
}

export class FakeKeyServer {
  readonly requests: KeyHttpRequest[] = [];
  private readonly devices = new Map<string, Map<string, SignedObject>>();
  private readonly oneTimeKeys = new Map<string, Map<string, Json>>();
  private readonly fallbackKeys = new Map<string, Map<string, Json>>();
  private readonly crossSigning = new Map<string, Record<string, SignedObject>>();
  private readonly inbox = new Map<string, ToDeviceEvent[]>();
  private readonly changes: string[] = [];
  private readonly syncPositions = new Map<string, number>();

  transportFor(userId: string, deviceId: string): KeyTransport {
    return async (request) => JSON.stringify(this.handle(userId, deviceId, request));
  }

  sync(userId: string, deviceId: string): SyncResponse {
    const key = deviceKey(userId, deviceId);
    const from = this.syncPositions.get(key) ?? 0;
    this.syncPositions.set(key, this.changes.length);
    const events = this.inbox.get(key) ?? [];
    this.inbox.set(key, []);
    const fallback = this.fallbackKeys.get(key) ?? new Map();
    return {
      next_batch: String(this.changes.length),
      to_device: { events },
      device_lists: { changed: [...new Set(this.changes.slice(from))], left: [] },
      device_one_time_keys_count: this.countOneTimeKeys(key),
      device_unused_fallback_key_types: [...new Set([...fallback.keys()].map((id) => id.split(':')[0]))],
    };
  }

  oneTimeKeyCount(userId: string, deviceId: string) {
    return this.oneTimeKeys.get(deviceKey(userId, deviceId))?.size ?? 0;
  }

  private handle(userId: string, deviceId: string, request: KeyHttpRequest): Json {
    this.requests.push(request);
    const path = request.path.slice(e2eePrefix.length);
    const body = request.body ? (JSON.parse(request.body) as Json) : {};
    if (path === '/keys/upload') return this.upload(userId, deviceId, body);
    if (path === '/keys/query') return this.query(userId, body);
    if (path === '/keys/claim') return this.claim(body);
    if (path === '/keys/device-signing/upload') return this.uploadSigningKeys(userId, body);
    if (path === '/keys/signatures/upload') return this.uploadSignatures(body);
    if (path.startsWith('/to-device/')) return this.toDevice(userId, path, body);
    throw new Error(`fake key server: no route for ${request.method} ${request.path}`);
  }

  private upload(userId: string, deviceId: string, body: Json): Json {
    const key = deviceKey(userId, deviceId);
    const deviceKeys = body.device_keys as SignedObject | undefined;
    if (deviceKeys) {
      if (deviceKeys.user_id !== userId || deviceKeys.device_id !== deviceId) {
        throw new Error('device keys belong to another user or device');
      }
      const userDevices = this.devices.get(userId) ?? new Map<string, SignedObject>();
      userDevices.set(deviceId, deviceKeys);
      this.devices.set(userId, userDevices);
      this.changes.push(userId);
    }
    const store = this.oneTimeKeys.get(key) ?? new Map<string, Json>();
    for (const [id, value] of Object.entries((body.one_time_keys as Json | undefined) ?? {})) {
      store.set(id, value as Json);
    }
    this.oneTimeKeys.set(key, store);
    const fallback = (body.fallback_keys as Json | undefined) ?? {};
    if (Object.keys(fallback).length > 0) {
      this.fallbackKeys.set(key, new Map(Object.entries(fallback) as [string, Json][]));
    }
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
    return {
      device_keys: deviceKeys,
      master_keys: masterKeys,
      self_signing_keys: selfSigningKeys,
      user_signing_keys: userSigningKeys,
      failures: {},
    };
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
          const fallback = [...(this.fallbackKeys.get(key)?.entries() ?? [])].find(([id]) =>
            id.startsWith(`${algorithm}:`),
          );
          if (fallback) found = fallback;
        }
        if (!found) continue;
        claimed[userId] = claimed[userId] ?? {};
        claimed[userId][deviceId] = { [found[0]]: found[1] };
      }
    }
    return { one_time_keys: claimed, failures: {} };
  }

  private uploadSigningKeys(userId: string, body: Json): Json {
    const current = this.crossSigning.get(userId) ?? {};
    for (const [field, usage] of [
      ['master_key', 'master'],
      ['self_signing_key', 'self_signing'],
      ['user_signing_key', 'user_signing'],
    ] as const) {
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

  private toDevice(senderId: string, path: string, body: Json): Json {
    const [, , eventType] = path.split('/');
    const messages = (body.messages as Record<string, Record<string, unknown>>) ?? {};
    for (const [userId, deviceContents] of Object.entries(messages)) {
      for (const [deviceId, content] of Object.entries(deviceContents)) {
        const targets = deviceId === '*' ? [...(this.devices.get(userId)?.keys() ?? [])] : [deviceId];
        for (const target of targets) {
          const key = deviceKey(userId, target);
          const events = this.inbox.get(key) ?? [];
          events.push({ sender: senderId, type: decodeURIComponent(eventType), content });
          this.inbox.set(key, events);
        }
      }
    }
    return {};
  }
}
