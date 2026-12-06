import { describe, expect, it, vi } from 'vitest';
import { encryptedDrawingSender } from './sendEncryptedDrawing';

const decryptedSourceBlob = vi.fn();
vi.mock('@/shared/e2eeMedia/decryptedSource', () => ({ decryptedSourceBlob: (...args: unknown[]) => decryptedSourceBlob(...args) }));

describe('drawing on a photo in an encrypted chat', () => {
  it('decrypts the photo and sends it again through the encrypted upload with the drawing, as a reply', async () => {
    const photo = new Blob(['pixels'], { type: 'image/webp' });
    decryptedSourceBlob.mockResolvedValue(photo);
    const upload = vi.fn(async () => ({ id: 'm2' }));
    const drawing = { version: 1 as const, items: [{ type: 'stroke' as const, color: '#ef4444', width: 0.01, points: [0.1, 0.1, 0.2, 0.2] }] };

    const sent = await encryptedDrawingSender(upload)({ messageId: '41', attachmentId: 'att-1', url: 'e2ee-media:att-1/hash', name: 'a.webp' }, drawing);

    expect(decryptedSourceBlob).toHaveBeenCalledWith('e2ee-media:att-1/hash');
    const [{ url, formData }] = upload.mock.calls[0] as unknown as [{ url: string; formData: FormData }];
    expect(url).toBe('/messages/upload');
    const file = formData.get('file') as File;
    expect(file).toMatchObject({ name: 'a.webp', type: 'image/webp', size: photo.size });
    expect(JSON.parse(String(formData.get('drawings')))).toEqual([drawing]);
    expect(formData.get('reply_to')).toBe('41');
    expect(formData.get('client_temp_id')).toBe(sent.clientTempId);
    expect(sent.created).toEqual({ id: 'm2' });
  });
});
