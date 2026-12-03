import { problemCode, problemStatus } from '@/shared/api/problem';

export type TopicsError = 'blocked' | 'invalid' | 'notPublic' | 'forbidden' | 'failed';

const problemMessages = (error: unknown): string[] => {
  const data = (error as { data?: { errors?: unknown } } | null)?.data;
  const errors = Array.isArray(data?.errors) ? data.errors : [];
  return errors.map((item) => (typeof item?.message === 'string' ? item.message.toLowerCase() : ''));
};

export const topicsErrorOf = (error: unknown): TopicsError => {
  const status = (error as { status?: unknown } | null)?.status ?? problemStatus(error);
  if (status === 403) return 'forbidden';
  if (status !== 422 && problemCode(error) !== 'validation_failed') return 'failed';
  const messages = problemMessages(error);
  if (messages.some((message) => message.includes('not allowed'))) return 'blocked';
  if (messages.some((message) => message.includes('only public channels'))) return 'notPublic';
  return 'invalid';
};
