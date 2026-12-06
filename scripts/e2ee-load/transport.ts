import { connect, type ClientHttp2Session } from 'node:http2';

export type HttpVersion = '2' | '1.1';

export interface Answer {
  status: number;
  ok: boolean;
  headers: Headers;
  text: string;
}

export interface Transport {
  send: (url: string, method: string, headers: Record<string, string>, body?: string | Uint8Array<ArrayBuffer>) => Promise<Answer>;
  close: () => void;
}

const answer = (status: number, headers: Headers, text: string): Answer => ({ status, ok: status >= 200 && status < 300, headers, text });

const fetchTransport = (): Transport => ({
  async send(url, method, headers, body) {
    const response = await fetch(url, { method, headers, body });
    return answer(response.status, response.headers, await response.text());
  },
  close: () => undefined,
});

const http2Transport = (): Transport => {
  let session: ClientHttp2Session | null = null;
  const open = (origin: string) => {
    if (session && !session.closed && !session.destroyed) return session;
    const next = connect(origin);
    next.on('error', () => undefined);
    next.on('close', () => {
      if (session === next) session = null;
    });
    session = next;
    return next;
  };
  return {
    send(url, method, headers, body) {
      const { origin, pathname, search } = new URL(url);
      const lower = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
      return new Promise<Answer>((resolve, reject) => {
        const stream = open(origin).request({ ':method': method, ':path': pathname + search, ...lower });
        const chunks: Buffer[] = [];
        const received = new Headers();
        let status = 0;
        stream.on('response', (head) => {
          status = Number(head[':status']);
          for (const [name, value] of Object.entries(head)) {
            if (!name.startsWith(':') && value !== undefined) received.set(name, Array.isArray(value) ? value.join(', ') : String(value));
          }
        });
        stream.on('data', (chunk: Buffer) => { chunks.push(chunk); });
        stream.on('end', () => { resolve(answer(status, received, Buffer.concat(chunks).toString('utf8'))); });
        stream.on('error', reject);
        stream.end(body);
      });
    },
    close() {
      session?.close();
      session = null;
    },
  };
};

export const createTransport = (version: HttpVersion): Transport => (version === '2' ? http2Transport() : fetchTransport());
