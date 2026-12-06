import type { components } from '@/shared/api/generated/schema';
import { encodeBase64Url, type EncryptedSecret } from '@/shared/lib/secretCipher';
import { EXPLANATION_MAX, fitsText, isRecord, MAX_OPTIONS, OPTION_MAX, POLL_MSGTYPE, QUESTION_MAX, textLength } from './pollLimits';
import { isSealedAnswer, sealAnswer, type QuizAnswer } from './quizAnswer';

type PollCreate = components['schemas']['PollCreate'];
export type SealedPollCreate = components['schemas']['SealedPollCreate'];

export interface SealedPollContent {
  msgtype: typeof POLL_MSGTYPE;
  body: string;
  question: string;
  options: string[];
  multiple_answers: boolean;
  anonymous: boolean;
  quiz: boolean;
  poll_key: string;
  sealed_answer?: EncryptedSecret;
}

export interface PollSeal {
  content: SealedPollContent;
  sealedPoll: SealedPollCreate;
}

export class PollNotSealable extends Error {
  constructor() { super('The poll does not fit the limits of an encrypted chat.'); }
}

const KEY = /^[A-Za-z0-9_-]{43}$/;

const validOptions = (options: unknown): options is string[] => Array.isArray(options) && options.length >= 2 && options.length <= MAX_OPTIONS
  && options.every((option) => fitsText(option, OPTION_MAX));

export const parsePollContent = (content: Record<string, unknown> | undefined): SealedPollContent | null => {
  if (!content || content.msgtype !== POLL_MSGTYPE || typeof content.body !== 'string') return null;
  const { question, options, multiple_answers: multiple, anonymous, quiz, poll_key: pollKey, sealed_answer: sealed } = content;
  if (!fitsText(question, QUESTION_MAX) || !validOptions(options)) return null;
  if (typeof multiple !== 'boolean' || typeof anonymous !== 'boolean' || typeof quiz !== 'boolean') return null;
  if (typeof pollKey !== 'string' || !KEY.test(pollKey)) return null;
  if (quiz ? multiple || !isSealedAnswer(sealed) : sealed !== undefined) return null;
  return {
    msgtype: POLL_MSGTYPE, body: content.body, question, options, multiple_answers: multiple, anonymous, quiz, poll_key: pollKey,
    ...(quiz && isSealedAnswer(sealed) ? { sealed_answer: sealed } : {}),
  };
};

const quizOf = (create: PollCreate, optionCount: number): QuizAnswer | null => {
  if (!create.quiz) return null;
  const { correct_option: correct } = create.quiz;
  const explanation = create.quiz.explanation?.trim();
  if (!Number.isInteger(correct) || correct < 0 || correct >= optionCount) throw new PollNotSealable();
  if (explanation && textLength(explanation) > EXPLANATION_MAX) throw new PollNotSealable();
  return { correct_option: correct, ...(explanation ? { explanation } : {}) };
};

export const sealPoll = async (create: PollCreate): Promise<PollSeal> => {
  const question = create.question.trim();
  const options = create.options.map((option) => option.trim());
  if (!fitsText(question, QUESTION_MAX) || !validOptions(options) || new Set(options).size !== options.length) throw new PollNotSealable();
  const answer = quizOf(create, options.length);
  const quiz = answer ? await sealAnswer(answer) : null;
  const content: SealedPollContent = {
    msgtype: POLL_MSGTYPE, body: `📊 ${question}`, question, options, multiple_answers: !quiz && create.multiple_answers,
    anonymous: create.anonymous, quiz: !!quiz, poll_key: encodeBase64Url(crypto.getRandomValues(new Uint8Array(32))),
    ...(quiz ? { sealed_answer: quiz.sealed } : {}),
  };
  const sealedPoll: SealedPollCreate = {
    anonymous: create.anonymous, quiz: !!quiz, ...(create.close_at ? { close_at: create.close_at } : {}), ...(quiz ? { reveal_key: quiz.revealKey } : {}),
  };
  return { content, sealedPoll };
};

export const pollCreateOf = (content: SealedPollContent, answer: QuizAnswer | null): PollCreate | null => (content.quiz && !answer ? null : {
  question: content.question,
  options: content.options,
  multiple_answers: content.multiple_answers,
  anonymous: content.anonymous,
  ...(content.quiz && answer ? { quiz: answer } : {}),
});

export const isPollContent = (content: unknown) => isRecord(content) && content.msgtype === POLL_MSGTYPE;
