import { describe, expect, it, vi } from 'vitest';
import { ContractProblem } from '@/shared/api/tasks';
import { sendWithFranked, type FrankedMessage } from './frankedReport';

const entry = (id: string): FrankedMessage => ({ message_id: id, text: `text ${id}`, franking_key: 'A'.repeat(43) });
const franked = [entry('1'), entry('2'), entry('3')];
const refused = (field: string) => new ContractProblem(422, { code: 'validation_failed', errors: [{ field, message: 'does not check out' }] });

describe('franked reports', () => {
  it('sends all franked messages when the server accepts them', async () => {
    const send = vi.fn(async () => undefined);

    await sendWithFranked(send, franked, '2');

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(franked);
  });

  it('falls back to the reported message, then to no text, when the server refuses the franked list', async () => {
    const send = vi.fn(async (attempt?: FrankedMessage[]) => {
      if (attempt) throw refused('franked');
    });

    await sendWithFranked(send, franked, '2');

    expect(send.mock.calls).toEqual([[franked], [[entry('2')]], [undefined]]);
  });

  it('stops at once on any other refusal', async () => {
    const send = vi.fn(async () => { throw refused('note'); });

    await expect(sendWithFranked(send, franked, '2')).rejects.toBeInstanceOf(ContractProblem);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('sends a plain report when nothing could be decrypted', async () => {
    const send = vi.fn(async () => undefined);

    await sendWithFranked(send, [], '2');

    expect(send).toHaveBeenCalledWith(undefined);
  });
});
