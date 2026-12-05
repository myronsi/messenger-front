export type RpcRequest = { id: number; method: string; args: unknown[] };
export type RpcResponse = { id: number; ok: true; value: unknown } | { id: number; ok: false; message: string };

export interface RpcPort {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
}

type Handlers = Record<string, (...args: never[]) => Promise<unknown>>;

export type RpcClient<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => Promise<infer R> ? (...args: A) => Promise<R> : never;
};

const isRequest = (data: unknown): data is RpcRequest => {
  const value = data as Partial<RpcRequest> | null;
  return !!value && typeof value.id === 'number' && typeof value.method === 'string' && Array.isArray(value.args);
};

const isResponse = (data: unknown): data is RpcResponse => {
  const value = data as Partial<RpcResponse> | null;
  return !!value && typeof value.id === 'number' && typeof value.ok === 'boolean';
};

export const serveRpc = (port: RpcPort, handlers: () => Handlers | null) => {
  const listener = (event: MessageEvent<unknown>) => {
    const request = event.data;
    if (!isRequest(request)) return;
    const reply = (response: RpcResponse) => port.postMessage(response);
    const handler = handlers()?.[request.method];
    if (!handler) {
      reply({ id: request.id, ok: false, message: `unknown method ${request.method}` });
      return;
    }
    (handler as (...args: unknown[]) => Promise<unknown>)(...request.args).then(
      (value) => reply({ id: request.id, ok: true, value }),
      (error: unknown) => reply({ id: request.id, ok: false, message: error instanceof Error ? error.message : String(error) }),
    );
  };
  port.addEventListener('message', listener);
  return () => port.removeEventListener('message', listener);
};

export class RpcClosed extends Error {
  constructor() { super('The crypto worker stopped.'); }
}

export const connectRpc = <T,>(port: RpcPort) => {
  let nextId = 1;
  let closed = false;
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: unknown) => void }>();
  const listener = (event: MessageEvent<unknown>) => {
    const response = event.data;
    if (!isResponse(response)) return;
    const waiting = pending.get(response.id);
    if (!waiting) return;
    pending.delete(response.id);
    if (response.ok) waiting.resolve(response.value);
    else waiting.reject(new Error(response.message));
  };
  port.addEventListener('message', listener);
  const call = (method: string, args: unknown[]) => new Promise<unknown>((resolve, reject) => {
    if (closed) {
      reject(new RpcClosed());
      return;
    }
    const id = nextId++;
    pending.set(id, { resolve, reject });
    port.postMessage({ id, method, args } satisfies RpcRequest);
  });
  const client = new Proxy({}, {
    get: (_, method) => (typeof method === 'string' && method !== 'then' ? (...args: unknown[]) => call(method, args) : undefined),
  }) as RpcClient<T>;
  const close = () => {
    closed = true;
    port.removeEventListener('message', listener);
    for (const waiting of pending.values()) waiting.reject(new RpcClosed());
    pending.clear();
  };
  return { client, close };
};
