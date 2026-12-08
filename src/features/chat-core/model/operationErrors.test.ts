import { beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import type { Translations } from '@/shared/contexts/LanguageContext';

const toastError = vi.hoisted(() => vi.fn());
vi.mock('@/shared/ui/sonner', () => ({ toast: { error: toastError } }));

const { showOperationError } = await import('./operationErrors');

const translations = en as unknown as Translations;

describe('showOperationError', () => {
  beforeEach(() => { toastError.mockClear(); });

  it('shows the reaction limit the app already uses when the server refuses one more reaction', () => {
    const showModal = vi.fn();
    showOperationError({ operation: 'reaction_add', code: 'limit_reached', message: 'at most 20 reactions per message' }, translations, showModal);
    expect(toastError).toHaveBeenCalledWith(en.reactionLimit);
    expect(showModal).not.toHaveBeenCalled();
  });

  it.each(['chat_encrypted', 'chat_not_encrypted'])('says the reaction was not added when the server answers %s', (code) => {
    const showModal = vi.fn();
    showOperationError({ operation: 'reaction_add', code, message: 'the chat is end-to-end encrypted' }, translations, showModal);
    expect(toastError).toHaveBeenCalledWith(en.reactionEncryptionChanged);
    expect(showModal).not.toHaveBeenCalled();
  });

  it('keeps the dialog for other refused operations', () => {
    const showModal = vi.fn();
    showOperationError({ operation: 'edit', code: 'chat_encrypted', message: 'the chat is end-to-end encrypted' }, translations, showModal);
    showOperationError({ code: 'forbidden', message: 'not allowed' }, translations, showModal);
    expect(showModal.mock.calls).toEqual([[{ type: 'error', message: en.messageEncryptionChanged }], [{ type: 'error', message: 'not allowed' }]]);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('stays silent for a restricted account, which has its own notice', () => {
    const showModal = vi.fn();
    showOperationError({ operation: 'delete', code: 'account_restricted' }, translations, showModal);
    expect(showModal).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
  });
});
