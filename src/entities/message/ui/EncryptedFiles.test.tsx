import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/shared/contexts/LanguageProvider';
import { albumContent, fileContent, imageContent } from '@/shared/e2eeMedia/content';
import { DamagedFile, type EncryptedFile } from '@/shared/e2eeMedia/encryptedFile';
import { decryptedBlob, saveDecryptedFile } from '@/shared/e2eeMedia/decryptedMedia';
import { resetDecryptedSources } from '@/shared/e2eeMedia/decryptedSource';
import type { Message } from '../model/types';
import { EncryptedFiles } from './EncryptedFiles';

vi.mock('@/shared/e2eeMedia/decryptedMedia', () => ({ saveDecryptedFile: vi.fn(), decryptedBlob: vi.fn() }));
vi.mock('@/shared/auth/session', async (importOriginal) => ({ ...await importOriginal<object>(), useAccessToken: () => 'token' }));

const encryptedFile = (url: string): EncryptedFile => ({
  url, key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: 'a'.repeat(43) },
  iv: 'AAAAAAAAAAAAAAAAAAAAAA', hashes: { sha256: 'b'.repeat(43) }, v: 'v2',
});

const message = (kind: 'file' | 'image' = 'file'): Message => ({
  id: 'm1', type: 'file', sender: 'ann', timestamp: '2026-12-05T10:00:00Z', chat_id: '7', sender_id: '2',
  encrypted: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' },
  content: { attachment_id: 'a1', kind, file_url: '/api/v2/attachments/a1/content', file_name: '', file_type: 'application/octet-stream', file_size: 4096 },
} as Message);

type Declared = { id: string; kind: 'file' | 'image'; part?: 'thumbnail' | 'display' };

const withAttachments = (declared: Declared[]): Message => {
  const items = declared.map(({ id, kind, part }) => ({
    attachment_id: id, kind, part, file_url: `/api/v2/attachments/${id}/content`, file_name: '', file_type: 'application/octet-stream', file_size: 4096,
  }));
  return { ...message(), content: { ...items[0], album: items.length > 1 ? items : undefined } } as Message;
};

const renderFiles = (content: Record<string, unknown>, kind: 'file' | 'image' | Declared[] = 'file') => render(
  <LanguageProvider>
    <EncryptedFiles message={Array.isArray(kind) ? withAttachments(kind) : message(kind)} content={content} isMobile={false}
      getFileTypeConfig={() => undefined} trailing={<span data-testid="time" />} />
  </LanguageProvider>,
);

const photo = (id: string, name: string, thumbnail?: string) => imageContent({
  file: encryptedFile(id), name, mimetype: 'image/webp', size: 4096, w: 800, h: 600, thumbhash: '1QcSHQRnh493V4dIh4eXh1h4kJUI',
  ...(thumbnail ? { thumbnail: { file: encryptedFile(thumbnail), info: { mimetype: 'image/webp', size: 900, w: 480, h: 360 } } } : {}),
});

const pdf = () => fileContent({ file: encryptedFile('a1'), name: 'plan.pdf', mimetype: 'application/pdf', size: 4096 }, 'see page 2') as unknown as Record<string, unknown>;

let created = 0;

beforeEach(() => {
  localStorage.setItem('language', 'en');
  vi.mocked(saveDecryptedFile).mockReset();
  vi.mocked(decryptedBlob).mockReset().mockResolvedValue(new Blob(['pixels'], { type: 'image/webp' }));
  resetDecryptedSources();
  created = 0;
  URL.createObjectURL = () => `blob:photo-${(created += 1)}`;
  URL.revokeObjectURL = () => undefined;
});

describe('EncryptedFiles', () => {
  it('shows the file name and caption from inside the envelope and saves the decrypted file', async () => {
    vi.mocked(saveDecryptedFile).mockResolvedValue();
    renderFiles(pdf());
    expect(screen.getByText('plan.pdf')).toBeInTheDocument();
    expect(screen.getByTestId('message-caption')).toHaveTextContent('see page 2');
    expect(screen.getByTestId('time')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('download-file'));
    await waitFor(() => expect(saveDecryptedFile).toHaveBeenCalledOnce());
    const [url, file, name] = vi.mocked(saveDecryptedFile).mock.calls[0];
    expect(url).toMatch(/\/api\/v2\/attachments\/a1\/content$/);
    expect(file).toEqual(encryptedFile('a1'));
    expect(name).toBe('plan.pdf');
  });

  it('says the file is damaged when its hash does not match', async () => {
    vi.mocked(saveDecryptedFile).mockRejectedValue(new DamagedFile());
    renderFiles(pdf());
    fireEvent.click(screen.getByTestId('download-file'));
    await waitFor(() => expect(screen.getByTestId('file-transfer-status')).toHaveTextContent('This file is damaged'));
  });

  it('shows a mislabeled image as a plain file download', () => {
    const image = imageContent({ file: encryptedFile('a1'), name: 'cat.jpg', mimetype: 'image/jpeg', size: 4096, w: 10, h: 10 });
    renderFiles(image as unknown as Record<string, unknown>, 'file');
    expect(screen.getByText('cat.jpg')).toBeInTheDocument();
    expect(screen.getByTestId('download-file')).toBeInTheDocument();
  });

  it('refuses content that names a file the message does not carry', () => {
    renderFiles(fileContent({ file: encryptedFile('zz'), name: 'x.pdf', mimetype: 'application/pdf', size: 1 }) as unknown as Record<string, unknown>);
    expect(screen.getByTestId('encrypted-pending')).toHaveTextContent("This message can't be decrypted");
    expect(screen.queryByTestId('download-file')).not.toBeInTheDocument();
  });

  it('shows a photo from inside the envelope and decrypts only its thumbnail for the bubble', async () => {
    const content = { ...photo('a1', 'cat.webp', 'a2'), body: 'our cat' } as unknown as Record<string, unknown>;
    renderFiles(content, [{ id: 'a1', kind: 'image' }, { id: 'a2', kind: 'image', part: 'thumbnail' }]);
    const image = await screen.findByAltText('cat.webp');
    expect(image).toHaveAttribute('src', 'blob:photo-1');
    expect(image.getAttribute('data-media-source')).not.toContain('a'.repeat(43));
    expect(decryptedBlob).toHaveBeenCalledOnce();
    const [url, file, type] = vi.mocked(decryptedBlob).mock.calls[0];
    expect(url).toMatch(/\/attachments\/a2\/content$/);
    expect(file).toEqual(encryptedFile('a2'));
    expect(type).toBe('image/webp');
    expect(screen.getByTestId('message-caption')).toHaveTextContent('our cat');
    expect(screen.queryByTestId('download-file')).not.toBeInTheDocument();
  });

  it('lays out an album of photos as tiles', () => {
    const album = albumContent([photo('a1', 'one.webp'), photo('a2', 'two.webp')], 'trip');
    renderFiles(album as unknown as Record<string, unknown>, [{ id: 'a1', kind: 'image' }, { id: 'a2', kind: 'image' }]);
    const grid = screen.getByTestId('message-album');
    expect(within(grid).getByRole('button', { name: 'one.webp' })).toBeInTheDocument();
    expect(within(grid).getByRole('button', { name: 'two.webp' })).toBeInTheDocument();
    expect(screen.getByTestId('message-caption')).toHaveTextContent('trip');
  });
});
