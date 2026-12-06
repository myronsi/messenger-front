import { describe, expect, it } from 'vitest';
import { encodeBase64, sealBytes } from '@/shared/lib/secretCipher';
import { emptyTally, gradeVotes, mergeVotes, resultsOf, type PollShape } from './pollTally';
import { encodeVote, maskOf, sealVote, VOTE_NAME } from './pollVote';

const pollKey = crypto.getRandomValues(new Uint8Array(32));
const single: PollShape = { optionCount: 3, multiple: false, anonymous: false };
const anonymous: PollShape = { optionCount: 3, multiple: true, anonymous: true };

const vote = (options: number[], voterId: string | null, counter = 10, key = pollKey) => sealVote(key, { mask: maskOf(options), counter, voterId });
const tally = (votes: { voter_id?: string; slot?: string; ciphertext: string | null; version: number }[], shape: PollShape, from = emptyTally()) =>
  mergeVotes(from, { version: Math.max(0, ...votes.map((entry) => entry.version)), votes }, pollKey, shape);

describe('counting sealed votes', () => {
  it('counts valid public votes with their voters', async () => {
    const counted = await tally([
      { voter_id: '1', ciphertext: await vote([0], '1'), version: 1 },
      { voter_id: '2', ciphertext: await vote([2], '2'), version: 2 },
      { voter_id: '3', ciphertext: await vote([0], '3'), version: 3 },
    ], single);
    expect(resultsOf(counted, 3)).toEqual({ counts: [2, 0, 1], total: 3, voters: [['1', '3'], [], ['2']] });
    expect(counted.version).toBe(3);
  });

  it('drops a bad MAC, an empty mask, bits beyond the last option and two bits in a single answer', async () => {
    const wrongKey = crypto.getRandomValues(new Uint8Array(32));
    const counted = await tally([
      { voter_id: '1', ciphertext: await vote([0], '1', 10, wrongKey), version: 1 },
      { voter_id: '2', ciphertext: await sealVote(pollKey, { mask: 0, counter: 1, voterId: '2' }), version: 2 },
      { voter_id: '3', ciphertext: await vote([3], '3'), version: 3 },
      { voter_id: '4', ciphertext: await vote([0, 1], '4'), version: 4 },
      { voter_id: '5', ciphertext: await vote([1], '5'), version: 5 },
    ], single);
    expect(resultsOf(counted, 3)).toEqual({ counts: [0, 1, 0], total: 1, voters: [[], ['5'], []] });
  });

  it('drops a public vote whose inner voter differs from voter_id', async () => {
    const counted = await tally([{ voter_id: '2', ciphertext: await vote([0], '1'), version: 1 }], single);
    expect(resultsOf(counted, 3).total).toBe(0);
  });

  it('drops a plaintext of another version', async () => {
    const plain = encodeVote({ mask: 1, counter: 1, voterId: '1' });
    plain[0] = 9;
    const sealed = await sealBytes(plain, pollKey, VOTE_NAME);
    const wire = new Uint8Array([...sealed.iv, ...sealed.ciphertext, ...sealed.mac]);
    const counted = await tally([{ voter_id: '1', ciphertext: encodeBase64(wire), version: 1 }], single);
    expect(resultsOf(counted, 3).total).toBe(0);
  });

  it('keeps the newer counter when the server replays an older vote', async () => {
    const first = await tally([{ voter_id: '1', ciphertext: await vote([1], '1', 20), version: 5 }], single);
    const replayed = await tally([{ voter_id: '1', ciphertext: await vote([0], '1', 10), version: 6 }], single, first);
    expect(resultsOf(replayed, 3).counts).toEqual([0, 1, 0]);
    const changed = await tally([{ voter_id: '1', ciphertext: await vote([2], '1', 30), version: 7 }], single, replayed);
    expect(resultsOf(changed, 3).counts).toEqual([0, 0, 1]);
  });

  it('ignores entries that are not newer than the ones it has', async () => {
    const first = await tally([{ voter_id: '1', ciphertext: await vote([1], '1'), version: 5 }], single);
    const stale = await tally([{ voter_id: '1', ciphertext: null, version: 4 }], single, first);
    expect(resultsOf(stale, 3).total).toBe(1);
  });

  it('removes a vote on a null entry, and the voter can vote again', async () => {
    const first = await tally([{ slot: 'a', ciphertext: await vote([0, 1], null, 10), version: 1 }], anonymous);
    const taken = await tally([{ slot: 'a', ciphertext: null, version: 2 }], anonymous, first);
    expect(resultsOf(taken, 3)).toEqual({ counts: [0, 0, 0], total: 0, voters: [[], [], []] });
    const again = await tally([{ slot: 'a', ciphertext: await vote([2], null, 11), version: 3 }], anonymous, taken);
    expect(resultsOf(again, 3).counts).toEqual([0, 0, 1]);
  });

  it('counts one vote per slot and identical ciphertexts once in anonymous polls', async () => {
    const copied = await vote([1], null);
    const counted = await tally([
      { slot: 'a', ciphertext: copied, version: 1 },
      { slot: 'b', ciphertext: `${copied}=`, version: 2 },
      { slot: 'c', ciphertext: await vote([0, 2], null), version: 3 },
      { voter_id: '9', ciphertext: await vote([0], null), version: 4 },
    ], anonymous);
    expect(resultsOf(counted, 3)).toEqual({ counts: [1, 1, 1], total: 2, voters: [[], [], []] });
  });

  it('grades every counted quiz vote against the revealed answer', async () => {
    const quiz: PollShape = { optionCount: 3, multiple: false, anonymous: true };
    const counted = await tally([
      { slot: 'a', ciphertext: await vote([1], null), version: 1 },
      { slot: 'b', ciphertext: await vote([2], null), version: 2 },
      { slot: 'c', ciphertext: await vote([1], null), version: 3 },
      { slot: 'd', ciphertext: await vote([0, 1], null), version: 4 },
    ], quiz);
    expect(gradeVotes(counted, { correct_option: 1 })).toEqual({ right: 2, wrong: 1 });
  });
});
