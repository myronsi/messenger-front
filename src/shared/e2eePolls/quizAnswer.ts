import { decodeBase64, decryptSecret, encodeBase64Url, encryptSecret, type EncryptedSecret } from '@/shared/lib/secretCipher';
import { EXPLANATION_MAX, isRecord, textLength } from './pollLimits';

export const ANSWER_NAME = 'io.messenger.poll.answer';
export const ANSWER_BLOCK = 1024;
const REVEAL_KEY = /^[A-Za-z0-9_-]{43}$/;
const SEALED_FIELD = /^[A-Za-z0-9+/_-]{1,2048}={0,2}$/;

export interface QuizAnswer {
  correct_option: number;
  explanation?: string;
}

const utf8Length = (text: string) => new TextEncoder().encode(text).length;

export const padAnswer = (answer: QuizAnswer) => {
  const json = JSON.stringify({ correct_option: answer.correct_option, ...(answer.explanation ? { explanation: answer.explanation } : {}) });
  const size = Math.max(1, Math.ceil(utf8Length(json) / ANSWER_BLOCK)) * ANSWER_BLOCK;
  return json + ' '.repeat(size - utf8Length(json));
};

export const isSealedAnswer = (value: unknown): value is EncryptedSecret => isRecord(value)
  && ['iv', 'ciphertext', 'mac'].every((field) => typeof value[field] === 'string' && SEALED_FIELD.test(value[field] as string));

export const sealAnswer = async (answer: QuizAnswer) => {
  const revealKey = crypto.getRandomValues(new Uint8Array(32));
  const sealed = await encryptSecret(padAnswer(answer), revealKey, ANSWER_NAME);
  return { sealed, revealKey: encodeBase64Url(revealKey) };
};

const readAnswer = (text: string, optionCount: number): QuizAnswer | null => {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return null; }
  if (!isRecord(parsed)) return null;
  const { correct_option: correct, explanation } = parsed;
  if (!Number.isInteger(correct) || (correct as number) < 0 || (correct as number) >= optionCount) return null;
  if (explanation !== undefined && (typeof explanation !== 'string' || textLength(explanation) > EXPLANATION_MAX)) return null;
  return { correct_option: correct as number, ...(explanation ? { explanation } : {}) };
};

export const openAnswer = async (sealed: EncryptedSecret | undefined, revealKey: string | null | undefined, optionCount: number) => {
  if (!sealed || !revealKey || !REVEAL_KEY.test(revealKey)) return null;
  try {
    return readAnswer(await decryptSecret(sealed, decodeBase64(revealKey), ANSWER_NAME), optionCount);
  } catch {
    return null;
  }
};
