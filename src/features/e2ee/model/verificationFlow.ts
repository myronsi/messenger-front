import type { CryptoRuntime } from './cryptoRuntime';
import type { CryptoEngine } from './engine';
import { flushKeys, matrixUser, serverNameOf } from './encryptedChats';
import type { KeyApi } from './keyApi';
import type { KeyRequest } from './keyRequests';
import { sendKeyRequests } from './sendKeyRequests';
import { readServerBackup } from './setup';
import type { ContactTrust, VerificationView } from './verification';

type Runtime = Pick<CryptoRuntime, 'use' | 'keysChanged' | 'subscribeKeys' | 'subscribe' | 'getState' | 'flushSoon'>;
type Api = Pick<KeyApi, 'send' | 'getBackup'>;

export interface VerificationFlow {
  current(): VerificationView[];
  subscribe(listener: () => void): () => void;
  refresh(): Promise<void>;
  verifyThisDevice(): Promise<string>;
  askOwnDevices(): Promise<boolean>;
  verifyUser(localUserId: string): Promise<string[]>;
  contactTrust(localUserId: string): Promise<ContactTrust>;
  approveIdentity(localUserId: string): Promise<void>;
  accept(id: string): Promise<void>;
  confirm(id: string): Promise<void>;
  useEmoji(id: string): Promise<void>;
  showQrCode(id: string): Promise<void>;
  scanQrCode(id: string, bytes: Uint8Array): Promise<void>;
  answerQrScanned(id: string, matched: boolean): Promise<void>;
  cancel(id: string): Promise<void>;
  start(): () => void;
}

const NONE: VerificationView[] = [];

export const createVerificationFlow = (runtime: Runtime, api: Api): VerificationFlow => {
  let views = NONE;
  let queue = Promise.resolve();
  const listeners = new Set<() => void>();

  const publish = (next: VerificationView[]) => {
    if (JSON.stringify(next) === JSON.stringify(views)) return;
    views = next.length ? next : NONE;
    listeners.forEach((listener) => listener());
  };

  const serial = <T,>(task: () => Promise<T>) => {
    const run = queue.then(task);
    queue = run.then(() => undefined, () => undefined);
    return run;
  };

  const ready = () => runtime.getState().status === 'ready';

  const send = (requests: KeyRequest[]) => runtime.use((engine) => sendKeyRequests(engine, api.send, requests));

  const takeBackupKey = async () => {
    const keys = await runtime.use((engine) => engine.inboxBackupKeys());
    if (!keys.length) return;
    const server = await readServerBackup(api);
    if (!server) return;
    for (const privateKey of keys) {
      const imported = await runtime.use((engine, userId) => engine.importSecrets(userId, { backup: { privateKey, version: server.version } }, server));
      if (imported.backup) {
        await runtime.use((engine) => engine.clearBackupInbox());
        runtime.keysChanged();
        return;
      }
    }
  };

  const refresh = () => serial(async () => {
    if (!ready()) {
      publish(NONE);
      return;
    }
    publish(await runtime.use((engine) => engine.verifications()));
  });

  const advance = () => serial(async () => {
    if (!ready()) return;
    const { requests, current } = await runtime.use(async (engine) => ({
      requests: await engine.advanceVerifications(), current: await engine.verifications(),
    }));
    publish(current);
    await send(requests);
    runtime.flushSoon();
    await takeBackupKey();
    publish(await runtime.use((engine) => engine.verifications()));
  });

  const act = async <T,>(task: (engine: CryptoEngine, ownUserId: string) => Promise<{ value: T; requests: KeyRequest[] }>) => {
    const { value, requests } = await serial(() => runtime.use(task));
    await serial(() => send(requests));
    runtime.flushSoon();
    await advance().catch(() => undefined);
    return value;
  };

  const known = async (engine: CryptoEngine, ownUserId: string, localUserId: string) => {
    const user = matrixUser(localUserId, serverNameOf(ownUserId));
    await engine.trackUsers([user]);
    await flushKeys(engine, api.send);
    return user;
  };

  const requestsOnly = (task: (engine: CryptoEngine) => Promise<KeyRequest[]>) => async (engine: CryptoEngine) => ({
    value: undefined, requests: await task(engine),
  });

  const verifyThisDevice = () => act(async (engine) => {
    const { id, requests } = await engine.requestOwnVerification();
    return { value: id, requests };
  });

  const hasOtherOwnDevice = () => serial(() => runtime.use(async (engine, ownUserId) => {
    await engine.trackUsers([ownUserId]);
    await flushKeys(engine, api.send);
    return engine.hasOtherOwnDevice();
  }));

  return {
    current: () => views,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh,
    verifyThisDevice,
    askOwnDevices: async () => {
      if (!await hasOtherOwnDevice()) return false;
      await verifyThisDevice();
      return true;
    },
    verifyUser: (localUserId) => act(async (engine, ownUserId) => {
      const user = await known(engine, ownUserId, localUserId);
      const { ids, requests } = await engine.requestUserVerification(user);
      return { value: ids, requests };
    }),
    contactTrust: (localUserId) => serial(() => runtime.use(async (engine, ownUserId) => engine.contactTrust(await known(engine, ownUserId, localUserId)))),
    approveIdentity: async (localUserId) => {
      await serial(() => runtime.use(async (engine, ownUserId) => engine.approveIdentity(await known(engine, ownUserId, localUserId))));
      runtime.keysChanged();
    },
    accept: (id) => act(requestsOnly((engine) => engine.acceptVerification(id))),
    confirm: (id) => act(requestsOnly((engine) => engine.confirmEmoji(id))),
    useEmoji: (id) => act(requestsOnly((engine) => engine.startEmoji(id))),
    showQrCode: (id) => act(requestsOnly(async (engine) => { await engine.showQrCode(id); return []; })),
    scanQrCode: (id, bytes) => act(requestsOnly((engine) => engine.scanQrCode(id, bytes))),
    answerQrScanned: (id, matched) => act(requestsOnly((engine) => engine.answerQrScanned(id, matched))),
    cancel: (id) => act(requestsOnly((engine) => engine.cancelVerification(id))),
    start() {
      const kick = () => { void advance().catch(() => undefined); };
      let status = runtime.getState().status;
      const onState = () => {
        const next = runtime.getState().status;
        if (next === status) return;
        status = next;
        kick();
      };
      const stops = [runtime.subscribeKeys(kick), runtime.subscribe(onState)];
      kick();
      return () => stops.forEach((stop) => stop());
    },
  };
};
