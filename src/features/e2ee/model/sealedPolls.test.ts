import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import {
  emptyTally, gradeVotes, maskOf, mergeVotes, openAnswer, parsePollContent, pollKeyBytes, resultsOf, sealPoll, sealVote,
  type SealedPollContent,
} from '@/shared/e2eePolls';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, runtimes, sessionId, userId } from '../test/setupDevice';
import { decryptEnvelope, encryptText, type Envelope } from './encryptedChats';
import { protectHistory } from './setup';

const benId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const carolId = '@4e2a9c71-6b3d-4f8e-a1c5-9d7b2e4f6a83:messenger';
const local = (id: string) => id.slice(1, id.indexOf(':'));
const chatId = '9a3e7c51-2d4b-4f6a-8c1e-3b5d7f9a2c64';
const voters = { anna: '7217400317439950849', ben: '7217400317439950850', carol: '7217400317439950851' };

type Device = Awaited<ReturnType<typeof device>>;

const ready = async (server: FakeKeyServer, deviceId: string, owner: string) => {
  const created = await device(server, deviceId, owner);
  await protectHistory({ runtime: created.runtime, api: created.api, reauth: async () => { server.reauth(deviceId); } }, createRecoveryKey());
  const changed = vi.fn();
  const stop = created.runtime.subscribeKeys(changed);
  created.runtime.requestSync();
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  stop();
  return created;
};

const readPoll = async (reader: Device, messageId: string, envelope: Envelope) => {
  let content: SealedPollContent | null = null;
  await vi.waitFor(async () => {
    reader.runtime.requestSync();
    const result = await decryptEnvelope(reader.runtime, reader.api.send, { chatId, senderId: local(userId), messageId, sentAt: '2026-12-06T10:00:00Z', envelope });
    content = result.kind === 'text' ? parsePollContent(result.content) : null;
    expect(content).not.toBeNull();
  }, { timeout: 10_000 });
  return content as unknown as SealedPollContent;
};

describe('sealed polls between three devices', () => {
  beforeAll(async () => { await initAsync(); });
  afterEach(async () => { await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop())); });

  it('lets every member read the poll, vote and count the same result for public, anonymous and quiz polls', async () => {
    const server = new FakeKeyServer();
    const anna = await ready(server, sessionId, userId);
    const ben = await ready(server, 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21', benId);
    const carol = await ready(server, 'e7c3a1f9-5d2b-4a8e-9c6f-1b3d5e7a9c42', carolId);
    const kinds = [
      { messageId: 'm-public', create: { question: 'Lunch?', options: ['Pizza', 'Soup', 'Salad'], multiple_answers: true, anonymous: false } },
      { messageId: 'm-anonymous', create: { question: 'Lunch?', options: ['Pizza', 'Soup', 'Salad'], multiple_answers: false, anonymous: true } },
      {
        messageId: 'm-quiz',
        create: { question: '2 + 2?', options: ['3', '4', '5'], multiple_answers: false, anonymous: true, quiz: { correct_option: 1, explanation: 'Basic sums' } },
      },
    ];
    for (const { messageId, create } of kinds) {
      const sealed = await sealPoll(create);
      const { envelope } = await encryptText(anna.runtime, anna.api.send, chatId, [local(benId), local(carolId)], {
        body: sealed.content.body, content: { ...sealed.content },
      });
      expect(JSON.stringify(envelope)).not.toContain(sealed.content.poll_key);
      const copies = { anna: sealed.content, ben: await readPoll(ben, messageId, envelope), carol: await readPoll(carol, messageId, envelope) };
      expect(copies.ben).toEqual(sealed.content);
      expect(copies.carol.poll_key).toBe(sealed.content.poll_key);

      const choices = create.multiple_answers ? { anna: [0, 2], ben: [2], carol: [1, 2] } : { anna: [1], ben: [1], carol: [0] };
      const anonymous = create.anonymous;
      const votes = await Promise.all((['anna', 'ben', 'carol'] as const).map(async (name, index) => ({
        ...(anonymous ? { slot: `slot-${index}` } : { voter_id: voters[name] }),
        ciphertext: await sealVote(pollKeyBytes(copies[name].poll_key), { mask: maskOf(choices[name]), counter: 10, voterId: anonymous ? null : voters[name] }),
        version: index + 1,
      })));
      const shape = { optionCount: create.options.length, multiple: create.multiple_answers, anonymous };
      const counted = await Promise.all((['anna', 'ben', 'carol'] as const).map(async (name) => {
        const tally = await mergeVotes(emptyTally(), { version: 3, votes }, pollKeyBytes(copies[name].poll_key), shape);
        const answer = await openAnswer(copies[name].sealed_answer, sealed.sealedPoll.reveal_key, create.options.length);
        return { results: resultsOf(tally, create.options.length), grade: answer ? gradeVotes(tally, answer) : null, answer };
      }));
      expect(counted[1]).toEqual(counted[0]);
      expect(counted[2]).toEqual(counted[0]);
      expect(counted[0].results.total).toBe(3);
      if (messageId === 'm-public') expect(counted[0].results).toEqual({ counts: [1, 1, 3], total: 3, voters: [[voters.anna], [voters.carol], [voters.anna, voters.ben, voters.carol]] });
      if (messageId === 'm-anonymous') expect(counted[0].results).toEqual({ counts: [1, 2, 0], total: 3, voters: [[], [], []] });
      if (messageId === 'm-quiz') expect(counted[0]).toMatchObject({ grade: { right: 2, wrong: 1 }, answer: { correct_option: 1, explanation: 'Basic sums' } });
    }
  }, 60_000);
});
