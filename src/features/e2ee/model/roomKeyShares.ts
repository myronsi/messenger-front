import type { CryptoEngine } from './engine';
import type { KeyApi } from './keyApi';
import type { KeyCall, KeyRequest } from './keyRequests';

export const SHARE_PARALLEL = 6;

const MESSAGE_ID = 'org.matrix.msgid';

type Messages = Record<string, Record<string, Record<string, unknown>>>;

export const withoutMessageIds = (call: KeyCall): KeyCall => {
  if (call.kind !== 'to-device') return call;
  const body = JSON.parse(call.body) as { messages?: Messages };
  for (const devices of Object.values(body.messages ?? {})) {
    for (const content of Object.values(devices)) delete content[MESSAGE_ID];
  }
  return { ...call, body: JSON.stringify(body) };
};

export const sendRoomKeyShares = async (engine: CryptoEngine, send: KeyApi['send'], requests: KeyRequest[], parallel = SHARE_PARALLEL) => {
  const waiting = [...requests];
  const errors: unknown[] = [];
  let marks: Promise<void> = Promise.resolve();
  const mark = (request: KeyRequest, response: string) => {
    const { id, type } = request;
    if (!id || type === undefined) return marks;
    marks = marks.then(() => engine.markSent(id, type, response));
    return marks;
  };
  const lane = async () => {
    for (let request = waiting.shift(); request && !errors.length; request = waiting.shift()) {
      try {
        await mark(request, await send(withoutMessageIds(request.call)));
      } catch (error) {
        errors.push(error);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, waiting.length) }, lane));
  if (errors.length) throw errors[0];
};
