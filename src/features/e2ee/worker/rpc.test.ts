import { describe, expect, it } from 'vitest';
import { connectRpc, RpcClosed, serveRpc, type RpcPort } from './rpc';

const pair = () => {
  const channel = new MessageChannel();
  channel.port1.start();
  channel.port2.start();
  const close = () => { channel.port1.close(); channel.port2.close(); };
  return { host: channel.port1 as unknown as RpcPort, client: channel.port2 as unknown as RpcPort, close };
};

type Api = { add(a: number, b: number): Promise<number>; fail(): Promise<void>; slow(): Promise<string> };

describe('worker rpc', () => {
  it('answers calls by id, passes errors back and refuses unknown methods', async () => {
    const ports = pair();
    serveRpc(ports.host, () => ({
      add: async (a: number, b: number) => a + b,
      fail: async () => { throw new Error('store is locked'); },
    }));
    const { client } = connectRpc<Api>(ports.client);

    await expect(Promise.all([client.add(1, 2), client.add(3, 4)])).resolves.toEqual([3, 7]);
    await expect(client.fail()).rejects.toThrow('store is locked');
    await expect(client.slow()).rejects.toThrow('unknown method slow');
    ports.close();
  });

  it('rejects waiting and later calls once closed', async () => {
    const ports = pair();
    serveRpc(ports.host, () => ({ slow: () => new Promise<string>(() => undefined) }));
    const { client, close } = connectRpc<Api>(ports.client);
    const waiting = client.slow();

    close();

    await expect(waiting).rejects.toBeInstanceOf(RpcClosed);
    await expect(client.add(1, 1)).rejects.toBeInstanceOf(RpcClosed);
    expect(await Promise.resolve(client)).toBe(client);
    ports.close();
  });
});
