export const POLL_MSGTYPE = 'io.messenger.poll';
export const MAX_OPTIONS = 10;
export const QUESTION_MAX = 300;
export const OPTION_MAX = 100;
export const EXPLANATION_MAX = 200;

export const textLength = (text: string) => [...text].length;

export const fitsText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && textLength(value) <= max;

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
