import { ContractProblem } from '@/shared/api/tasks';

export type CommentSendError = 'off' | 'banned' | 'slow' | 'restricted' | 'failed';

const codeOf = (data: unknown) => (typeof data === 'object' && data !== null && 'code' in data ? String((data as { code: unknown }).code) : '');

export const commentErrorOf = (error: unknown, commentsOpen: boolean): CommentSendError => {
  if (!(error instanceof ContractProblem)) return 'failed';
  if (error.status === 429) return 'slow';
  if (error.status !== 403) return 'failed';
  if (codeOf(error.data) === 'account_restricted') return 'restricted';
  return commentsOpen ? 'banned' : 'off';
};

export interface SlowModeLabels {
  seconds: string;
  minutes: string;
  hours: string;
}

export const slowModeLabel = (seconds: number, labels: SlowModeLabels) => {
  if (seconds >= 3600 && seconds % 3600 === 0) return labels.hours.replace('{count}', String(seconds / 3600));
  if (seconds >= 60 && seconds % 60 === 0) return labels.minutes.replace('{count}', String(seconds / 60));
  return labels.seconds.replace('{count}', String(seconds));
};
