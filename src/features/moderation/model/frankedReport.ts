import type { components } from '@/shared/api/generated/schema';

export type FrankedMessage = components['schemas']['FrankedMessage'];

const fieldsOf = (data: unknown) => {
  const errors = typeof data === 'object' && data !== null ? (data as { errors?: unknown }).errors : undefined;
  return Array.isArray(errors) ? errors.map((entry) => (typeof entry === 'object' && entry !== null ? (entry as { field?: unknown }).field : undefined)) : [];
};

export const refusedFranked = (error: unknown) => {
  if (typeof error !== 'object' || error === null) return false;
  const { status, data } = error as { status?: unknown; data?: unknown };
  return status === 422 && fieldsOf(data).some((field) => typeof field === 'string' && field.replace(/^\//, '').startsWith('franked'));
};
