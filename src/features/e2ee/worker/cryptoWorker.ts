import { DeviceId, initAsync, OlmMachine, UserId } from '@matrix-org/matrix-sdk-crypto-wasm';

type StartRequest = { kind: 'start'; userId: string; deviceId: string; storeName: string };
type StopRequest = { kind: 'stop' };
type WorkerRequest = StartRequest | StopRequest;

export type CryptoWorkerEvent =
  | { kind: 'waiting-for-lock' }
  | { kind: 'ready'; curve25519: string; ed25519: string; startMs: number }
  | { kind: 'stopped' }
  | { kind: 'failed'; message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
let machine: OlmMachine | undefined;
let releaseLock: (() => void) | undefined;

const post = (event: CryptoWorkerEvent) => scope.postMessage(event);

const isRequest = (data: unknown): data is WorkerRequest => {
  const value = data as Partial<WorkerRequest> | null;
  return !!value && (value.kind === 'start' || value.kind === 'stop');
};

async function start(request: StartRequest) {
  post({ kind: 'waiting-for-lock' });
  await navigator.locks.request(`e2ee-crypto:${request.deviceId}`, async () => {
    const started = performance.now();
    try {
      await initAsync();
      machine = await OlmMachine.initialize(
        new UserId(request.userId),
        new DeviceId(request.deviceId),
        request.storeName,
      );
      const keys = machine.identityKeys;
      post({
        kind: 'ready',
        curve25519: keys.curve25519.toBase64(),
        ed25519: keys.ed25519.toBase64(),
        startMs: Math.round(performance.now() - started),
      });
    } catch (error) {
      post({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
      return;
    }
    await new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
  });
}

function stop() {
  machine?.close();
  machine = undefined;
  releaseLock?.();
  releaseLock = undefined;
  post({ kind: 'stopped' });
}

scope.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (!isRequest(event.data)) return;
  if (event.data.kind === 'start') void start(event.data);
  else stop();
});
