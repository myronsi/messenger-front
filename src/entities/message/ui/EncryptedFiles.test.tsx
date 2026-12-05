import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/shared/contexts/LanguageProvider';
import { fileContent, imageContent } from '@/shared/e2eeMedia/content';
import { DamagedFile, type EncryptedFile } from '@/shared/e2eeMedia/encryptedFile';
import { saveDecryptedFile } from '@/shared/e2eeMedia/decryptedMedia';
import type { Message } from '../model/types';
import { EncryptedFiles } from './EncryptedFiles';

vi.mock('@/shared/e2eeMedia/decryptedMedia', () => ({ saveDecryptedFile: vi.fn() }));

const encryptedFile = (url: string): EncryptedFile => ({
  url, key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: 'a'.repeat(43) },
  iv: 'AAAAAAAAAAAAAAAAAAAAAA', hashes: { sha256: 'b'.repeat(43) }, v: 'v2',
});

const message = (kind: 'file' | 'image' = 'file'): Message => ({
  id: 'm1', type: 'file', sender: 'ann', timestamp: '2026-12-05T10:00:00Z', chat_id: '7', sender_id: '2',
  encrypted: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' },
  content: { attachment_id: 'a1', kind, file_url: '/api/v2/attachments/a1/content', file_name: '', file_type: 'application/octet-stream', file_size: 4096 },
} as Message);

const renderFiles = (content: Record<string, unknown>, kind: 'file' | 'image' = 'file') => render(
  <LanguageProvider>
    <EncryptedFiles message={message(kind)} content={content} isMobile={false} getFileTypeConfig={() => undefined} trailing={<span data-testid="time" />} />
  </LanguageProvider>,
);

const pdf = () => fileContent({ file: encryptedFile('a1'), name: 'plan.pdf', mimetype: 'application/pdf', size: 4096 }, 'see page 2') as unknown as Record<string, unknown>;

beforeEach(() => {
  localStorage.setItem('language', 'en');
  vi.mocked(saveDecryptedFile).mockReset();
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
});
