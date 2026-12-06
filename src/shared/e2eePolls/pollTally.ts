import type { components } from '@/shared/api/generated/schema';
import { stripBase64Padding } from '@/shared/auth/deviceRecoveryKey';
import { decodeVote, openVote, optionsOf } from './pollVote';
import type { QuizAnswer } from './quizAnswer';

type SealedVote = components['schemas']['SealedVote'];

export interface PollShape {
  optionCount: number;
  multiple: boolean;
  anonymous: boolean;
}

export interface CountedVote {
  voterId: string | null;
  options: number[];
  counter: number;
  ciphertext: string;
}

interface TallyEntry {
  version: number;
  counter: number;
  vote: CountedVote | null;
}

export interface Tally {
  version: number;
  entries: ReadonlyMap<string, TallyEntry>;
}

export interface PollResults {
  counts: number[];
  total: number;
  voters: string[][];
}

export const emptyTally = (): Tally => ({ version: 0, entries: new Map() });

const sameCiphertext = (ciphertext: string) => stripBase64Padding(ciphertext.replace(/-/g, '+').replace(/_/g, '/'));

export const choiceOf = (mask: number, shape: PollShape) => {
  if (mask === 0 || mask >= 1 << shape.optionCount) return null;
  const options = optionsOf(mask);
  return !shape.multiple && options.length > 1 ? null : options;
};

export const readVote = async (pollKey: Uint8Array<ArrayBuffer>, shape: PollShape, ciphertext: string, voterId?: string): Promise<CountedVote | null> => {
  const plain = await openVote(pollKey, ciphertext);
  const vote = plain && decodeVote(plain, !shape.anonymous);
  const options = vote && choiceOf(vote.mask, shape);
  if (!vote || !options) return null;
  if (!shape.anonymous && (voterId === undefined || vote.voterId !== voterId)) return null;
  return { voterId: vote.voterId, options, counter: vote.counter, ciphertext: sameCiphertext(ciphertext) };
};

const keyOf = (vote: SealedVote, shape: PollShape) => (shape.anonymous ? vote.slot : vote.voter_id);

export const mergeVotes = async (
  tally: Tally, page: { version: number; votes: SealedVote[] }, pollKey: Uint8Array<ArrayBuffer>, shape: PollShape,
): Promise<Tally> => {
  const entries = new Map(tally.entries);
  for (const vote of page.votes) {
    const key = keyOf(vote, shape);
    const previous = key ? entries.get(key) : undefined;
    if (!key || (previous && previous.version >= vote.version)) continue;
    const counted = vote.ciphertext === null ? null : await readVote(pollKey, shape, vote.ciphertext, vote.voter_id);
    if (previous && counted && counted.counter < previous.counter) entries.set(key, { ...previous, version: vote.version });
    else entries.set(key, { version: vote.version, counter: Math.max(previous?.counter ?? -1, counted?.counter ?? -1), vote: counted });
  }
  return { version: Math.max(tally.version, page.version), entries };
};

export const resultsOf = (tally: Tally, optionCount: number): PollResults => {
  const counts = Array.from({ length: optionCount }, () => 0);
  const voters = Array.from({ length: optionCount }, (): string[] => []);
  const seen = new Set<string>();
  const keys = [...tally.entries.keys()].sort((a, b) => Number(a > b) - Number(a < b));
  for (const key of keys) {
    const vote = tally.entries.get(key)?.vote;
    if (!vote || seen.has(vote.ciphertext)) continue;
    seen.add(vote.ciphertext);
    vote.options.forEach((index) => {
      counts[index] += 1;
      if (vote.voterId !== null) voters[index].push(vote.voterId);
    });
  }
  return { counts, total: seen.size, voters };
};

export const gradeVotes = (tally: Tally, answer: QuizAnswer) => {
  let right = 0;
  let wrong = 0;
  const seen = new Set<string>();
  tally.entries.forEach(({ vote }) => {
    if (!vote || seen.has(vote.ciphertext)) return;
    seen.add(vote.ciphertext);
    if (vote.options.length === 1 && vote.options[0] === answer.correct_option) right += 1;
    else wrong += 1;
  });
  return { right, wrong };
};
