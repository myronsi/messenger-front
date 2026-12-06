import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetImportNames, importNameOf, rememberImportNames } from '@/entities/message';
import { resetEncryptedTextCache, setEncryptedTextProvider, type EncryptedTextProvider } from '@/shared/lib/encryptedText';
import { importHeaderContent } from '@/shared/lib/importHeader';
import { loadImportHeaders } from './importHeaders';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ apiClient: { GET: (...args: unknown[]) => get(...args) } }));

const KEY = 'k5Qm2ZrT0aBcDeFgHiJkLm';
const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'HEADER', session_id: 'S', sender_key: 'K', device_id: 'D' };

const headerPage = (id: string, extra: Record<string, unknown> = {}) => ({
  data: { items: [{ id, chat_id: '7', type: 'text', sender: { id: '1' }, encrypted: envelope, created_at: '2026-12-06T10:00:00Z', is_deleted: false, ...extra }] },
});

const readsHeader = (importId: string) => {
  const read = vi.fn(async () => ({
    kind: 'text' as const, text: 'People: Anna', confirmed: true, header: importHeaderContent({ importId, senders: { [KEY]: 'Anna' } }, 'People: Anna'),
  }));
  const provider: EncryptedTextProvider = { ownUserId: () => '2', encrypt: vi.fn(), read, subscribe: () => () => undefined };
  setEncryptedTextProvider(provider);
  return read;
};

afterEach(() => {
  get.mockReset();
  forgetImportNames();
  setEncryptedTextProvider(null);
  resetEncryptedTextCache();
});

describe('names of an encrypted import on a new device', () => {
  it('fetches the header message alone by header_message_id and learns the names from its envelope', async () => {
    const read = readsHeader('9');
    get.mockResolvedValue(headerPage('500'));
    await loadImportHeaders('7', [{ id: '9', header_message_id: '500' }, { id: '10' }]);
    expect(get).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledWith('/chats/{chat_id}/messages', { params: { path: { chat_id: '7' }, query: { around: '500', limit: 1 } } });
    await vi.waitFor(() => expect(importNameOf('9', KEY, '1')).toBe('Anna'));
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ chatId: '7', senderId: '1', messageId: '500', envelope }));
  });

  it('asks once per header, and not when the names are known already', async () => {
    readsHeader('11');
    get.mockResolvedValue(headerPage('501'));
    rememberImportNames('12', '1', { [KEY]: 'Ben' });
    await loadImportHeaders('7', [{ id: '11', header_message_id: '501' }, { id: '12', header_message_id: '502' }]);
    await loadImportHeaders('7', [{ id: '11', header_message_id: '501' }]);
    expect(get).toHaveBeenCalledOnce();
    expect(get.mock.calls[0][1].params.query.around).toBe('501');
  });

  it('asks again after a failed request, but not for a header that is gone', async () => {
    readsHeader('13');
    get.mockResolvedValueOnce({ error: { status: 503 } }).mockResolvedValueOnce(headerPage('503'));
    await loadImportHeaders('7', [{ id: '13', header_message_id: '503' }]);
    expect(importNameOf('13', KEY, '1')).toBeNull();
    await loadImportHeaders('7', [{ id: '13', header_message_id: '503' }]);
    await vi.waitFor(() => expect(importNameOf('13', KEY, '1')).toBe('Anna'));

    get.mockResolvedValue(headerPage('504', { is_deleted: true, encrypted: null }));
    await loadImportHeaders('7', [{ id: '14', header_message_id: '504' }]);
    await loadImportHeaders('7', [{ id: '14', header_message_id: '504' }]);
    expect(get).toHaveBeenCalledTimes(3);
  });
});
