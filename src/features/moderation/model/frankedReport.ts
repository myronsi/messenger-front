import type { components } from '@/shared/api/generated/schema';
import { ContractProblem } from '@/shared/api/tasks';

export type FrankedMessage = components['schemas']['FrankedMessage'];

const fieldsOf = (data: unknown) => {
  const errors = typeof data === 'object' && data !== null ? (data as { errors?: unknown }).errors : undefined;
  return Array.isArray(errors) ? errors.map((entry) => (typeof entry === 'object' && entry !== null ? (entry as { field?: unknown }).field : undefined)) : [];
};

export const refusedFranked = (error: unknown) => error instanceof ContractProblem && error.status === 422
  && fieldsOf(error.data).some((field) => typeof field === 'string' && field.replace(/^\//, '').startsWith('franked'));

export const frankedAttempts = (franked: FrankedMessage[] | undefined, messageId: string): (FrankedMessage[] | undefined)[] => {
  if (!franked?.length) return [undefined];
  const reported = franked.filter((entry) => entry.message_id === messageId);
  return [franked, ...(reported.length && reported.length < franked.length ? [reported] : []), undefined];
};

export const sendWithFranked = async (send: (franked?: FrankedMessage[]) => Promise<void>, franked: FrankedMessage[] | undefined, messageId: string) => {
  const attempts = frankedAttempts(franked, messageId);
  for (const [index, attempt] of attempts.entries()) {
    try {
      await send(attempt);
      return;
    } catch (error) {
      if (index === attempts.length - 1 || !refusedFranked(error)) throw error;
    }
  }
};
