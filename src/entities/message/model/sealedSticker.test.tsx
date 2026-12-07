import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from './types';
import { useMessageSticker } from './sealedSticker';

const get = vi.hoisted(() => vi.fn());
const states = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/shared/api/client', () => ({ apiClient: { GET: (...args: unknown[]) => get(...args) } }));
vi.mock('./encryptedMessage', () => ({ useMessageEnvelope: (message: { id: string } | null) => (message ? states.get(message.id) ?? { kind: 'reading' } : null) }));

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' };
const image = (id: string) => ({ id, url: `/api/v2/attachments/${id}/content`, kind: 'image', content_type: 'image/webp', filename: 'sticker.webp', size: 10 });
const packOf = (packId: string, ids: string[]) => ({
  id: packId, version: 1, title: 'Cats', is_official: false, is_installed: false, is_mine: false, is_hidden: false, slug: 'PACKSLUG01',
  stickers: ids.map((id) => ({ id, pack_id: packId, pack_slug: 'PACKSLUG01', emoji: '🐱', is_animated: false, image: image(`img-${id}`) })),
});
const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });
const notFound = () => ({ error: { code: 'not_found' }, response: new Response(null, { status: 404 }) });

const sealedMessage = (id: string, content: Record<string, unknown> | null, extra: Partial<Message> = {}): Message => {
  states.set(id, content ? { kind: 'text', text: String(content.body ?? ''), content, confirmed: true } : { kind: 'waiting' });
  return {
    id, sender: 'anna', sender_id: '2', content: '', timestamp: '2026-12-07T00:23:00Z', type: 'message', read_by: [], encrypted: envelope, sealed_sticker: true,
    ...extra,
  };
};
const content = (stickerId: string, packId: string | null, slug: string | null = 'PACKSLUG01') => ({
  msgtype: 'io.messenger.sticker', body: '🐱', sticker_id: stickerId, ...(packId ? { pack_id: packId, pack_slug: slug } : {}),
});
const cleartext = (id: string) => ({ id, emoji: '🐶', image_url: `/api/v2/attachments/clear-${id}/content` });

describe('the sticker of a message', () => {
  beforeEach(() => {
    get.mockReset();
    states.clear();
  });

  it('keeps the sticker of a plain message', () => {
    const plain: Message = { id: '1', sender: 'anna', sender_id: '2', content: '🐱', timestamp: '', type: 'message', read_by: [], sticker: cleartext('7') };
    expect(renderHook(() => useMessageSticker(plain)).result.current).toEqual(cleartext('7'));
    expect(get).not.toHaveBeenCalled();
  });

  it('shows no sticker for an encrypted sticker that cannot be decrypted, even when the server sent one in cleartext', () => {
    const message = sealedMessage('2', null, { cleartext_sticker: cleartext('7') });
    expect(renderHook(() => useMessageSticker(message)).result.current).toBeUndefined();
    expect(get).not.toHaveBeenCalled();
  });

  it('loads the whole pack once by its id and slug and picks the sealed sticker from it', async () => {
    get.mockResolvedValue(ok(packOf('31', ['7', '8'])));
    const first = sealedMessage('3', content('7', '31'));
    const second = sealedMessage('4', content('8', '31'));

    const { result } = renderHook(() => [useMessageSticker(first), useMessageSticker(second)]);

    expect(result.current[0]).toMatchObject({ id: '7', emoji: '🐱' });
    expect(result.current[0]?.image_url).toBeUndefined();
    await waitFor(() => expect(result.current[0]?.image_url).toBe('/api/v2/attachments/img-7/content'));
    expect(result.current[1]?.image_url).toBe('/api/v2/attachments/img-8/content');
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/stickers/packs/{pack_id}', { params: { path: { pack_id: '31' }, query: { slug: 'PACKSLUG01' } } });
  });

  it('loads a built-in pack without a slug', async () => {
    get.mockResolvedValue(ok({ ...packOf('32', ['9']), slug: undefined, is_official: true }));
    const message = sealedMessage('5', content('9', '32', null));

    const { result } = renderHook(() => useMessageSticker(message));

    await waitFor(() => expect(result.current?.image_url).toBe('/api/v2/attachments/img-9/content'));
    expect(get).toHaveBeenCalledWith('/stickers/packs/{pack_id}', { params: { path: { pack_id: '32' } } });
  });

  it('falls back to the sealed emoji when the pack is not available', async () => {
    get.mockResolvedValue(notFound());
    const message = sealedMessage('6', content('7', '33'), { cleartext_sticker: cleartext('7') });

    const { result } = renderHook(() => useMessageSticker(message));

    await waitFor(() => expect(get).toHaveBeenCalled());
    await waitFor(() => expect(result.current).toBeUndefined());
  });

  it('loads the pack again once when it was loaded before the sticker was sent and does not hold it', async () => {
    get.mockResolvedValueOnce(ok(packOf('34', ['7']))).mockResolvedValueOnce(ok(packOf('34', ['7', '10']))).mockResolvedValue(ok(packOf('34', ['7', '10'])));
    const older = sealedMessage('7', content('7', '34'), { timestamp: '2020-01-01T00:00:00Z' });
    const { result: first } = renderHook(() => useMessageSticker(older));
    await waitFor(() => expect(first.current?.image_url).toBeDefined());

    const newer = sealedMessage('8', content('10', '34'), { timestamp: new Date(Date.now() + 60_000).toISOString() });
    const { result } = renderHook(() => useMessageSticker(newer));

    await waitFor(() => expect(result.current?.image_url).toBe('/api/v2/attachments/img-10/content'));
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('shows the sealed emoji when the sticker is not in the pack', async () => {
    get.mockResolvedValue(ok(packOf('35', ['7'])));
    const message = sealedMessage('9', content('11', '35'), { timestamp: '2020-01-01T00:00:00Z' });

    const { result } = renderHook(() => useMessageSticker(message));

    await waitFor(() => expect(get).toHaveBeenCalled());
    await waitFor(() => expect(result.current).toBeUndefined());
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('uses the cleartext sticker of an old encrypted sticker only when its id matches the sealed one', () => {
    const matching = sealedMessage('10', content('7', null), { cleartext_sticker: cleartext('7') });
    const other = sealedMessage('11', content('7', null), { cleartext_sticker: cleartext('8') });

    const { result } = renderHook(() => [useMessageSticker(matching), useMessageSticker(other)]);

    expect(result.current[0]).toEqual(cleartext('7'));
    expect(result.current[1]).toBeUndefined();
    expect(get).not.toHaveBeenCalled();
  });
});
