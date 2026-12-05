import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/shared/contexts/LanguageProvider';
import { audioContent, fileContent, videoContent, voiceContent } from '@/shared/e2eeMedia/content';
import type { EncryptedFile } from '@/shared/e2eeMedia/encryptedFile';
import type { EnvelopeText, EnvelopeToRead } from '@/shared/lib/encryptedText';
import { toProfileAudios, toProfilePhotos } from '../model/profileMedia';
import type { ChatAudio, ChatFile, ChatPhoto, EncryptedSource } from '../model/types';
import { ProfileAudiosPanel, ProfilePhotosPanel } from './ProfileChatPanels';
import { ProfileFilesPanel } from './ProfileFilesPanel';

const states = vi.hoisted(() => new Map<string, EnvelopeText>());
const playAudio = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/encryptedText', async (original) => ({
  ...await original<typeof import('@/shared/lib/encryptedText')>(),
  useEnvelopeText: (read: EnvelopeToRead | null) => (read ? states.get(read.messageId) ?? { kind: 'reading' } : null),
  envelopeText: (read: EnvelopeToRead) => states.get(read.messageId) ?? { kind: 'reading' },
}));
vi.mock('../model/audioPlayer', async (original) => ({ ...await original<typeof import('../model/audioPlayer')>(), playAudio }));
vi.mock('@/shared/e2eeMedia/decryptedMedia', () => ({
  saveDecryptedFile: vi.fn(), acquireDecryptedMedia: () => ({ promise: new Promise(() => undefined), release: vi.fn() }),
}));

const encryptedFile = (url: string): EncryptedFile => ({
  url, key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: 'a'.repeat(43) },
  iv: 'AAAAAAAAAAAAAAAAAAAAAA', hashes: { sha256: 'b'.repeat(43) }, v: 'v2',
});
const envelope = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' };
const contentUrl = (id: string) => `/api/v2/attachments/${id}/content`;

const listed = (id: string, kind: string, parts: { id: string; kind: string; part: 'thumbnail' | null }[] = []) => {
  const album = [{ id: `${id}-f`, kind, part: null }, ...parts].map((item) => ({
    attachment_id: item.id, kind: item.kind, part: item.part ?? undefined, file_url: contentUrl(item.id), file_name: '', file_type: 'application/octet-stream', file_size: 64,
  }));
  const source = {
    id, encrypted: envelope, chat_id: '7', sender_id: '2', timestamp: `2026-12-05T10:0${id.length}:00Z`, is_deleted: false,
    content: { ...album[0], album },
  } as unknown as EncryptedSource;
  return { id, timestamp: source.timestamp, sender: 'Ben', sender_username: 'ben', ...album[0], album, encrypted_message: source };
};

const decrypted = (id: string, content: object, text = '') => states.set(id, { kind: 'text', text, confirmed: true, content: content as Record<string, unknown> });

beforeEach(() => {
  localStorage.setItem('language', 'en');
  states.clear();
  playAudio.mockReset();
});

const wrap = (node: React.ReactNode) => render(<LanguageProvider>{node}</LanguageProvider>);

describe('media lists of an encrypted chat', () => {
  it('shows photos and videos by declared kind, decrypts the video details and keeps a placeholder for a message without its key', () => {
    const plain: ChatPhoto = { id: 'p1', timestamp: '2026-12-01T10:00:00Z', file_url: '/media/p1.jpg', file_name: 'old.jpg', file_type: 'image/jpeg' };
    const video = listed('1001', 'video', [{ id: 'v1-t', kind: 'video', part: 'thumbnail' }]);
    decrypted('1001', videoContent({
      file: encryptedFile('1001-f'), name: 'beach.mp4', mimetype: 'video/mp4', size: 64, w: 1280, h: 720, duration: 65_000,
      thumbnail: { file: encryptedFile('v1-t'), info: { mimetype: 'image/webp', size: 10, w: 480, h: 270 } },
    }));
    const locked = listed('20022', 'image');
    states.set('20022', { kind: 'waiting' });
    const onJump = vi.fn();

    wrap(<ProfilePhotosPanel photos={toProfilePhotos([plain, video, locked] as ChatPhoto[], 'Photo')} onJumpToMessage={onJump} />);

    const tile = screen.getByTestId('encrypted-media-tile');
    expect(tile).toHaveAttribute('data-kind', 'm.video');
    expect(tile).toHaveAccessibleName('beach.mp4');
    expect(within(tile).getByText('1:05')).toBeInTheDocument();
    expect(screen.getByTestId('encrypted-media-placeholder')).toHaveAccessibleName('Waiting for the key for this message');
    fireEvent.click(tile);
    expect(onJump).toHaveBeenCalledWith('1001');
  });

  it('lists voice and audio with names and durations, plays the decrypted track and shows a placeholder row', () => {
    const voice = listed('a1', 'voice');
    decrypted('a1', voiceContent({ file: encryptedFile('a1-f'), name: 'voice.webm', mimetype: 'audio/webm', size: 64, duration: 4200, waveform: Array(64).fill(128) }));
    const song = listed('a22', 'audio');
    decrypted('a22', audioContent({ file: encryptedFile('a22-f'), name: 'demo.mp3', mimetype: 'audio/mpeg', size: 64, duration: 181_000 }));
    const mislabeled = listed('a333', 'voice');
    decrypted('a333', fileContent({ file: encryptedFile('a333-f'), name: 'not-audio.bin', mimetype: 'application/octet-stream', size: 64 }));
    const locked = listed('a4444', 'voice');
    states.set('a4444', { kind: 'failed' });

    wrap(<ProfileAudiosPanel audios={toProfileAudios([voice, song, mislabeled, locked] as unknown as ChatAudio[], 'Audio')} />);

    expect(screen.getAllByTestId('profile-audio')).toHaveLength(2);
    expect(screen.getByText('demo.mp3')).toBeInTheDocument();
    expect(screen.getByText('not-audio.bin')).toBeInTheDocument();
    expect(screen.getByTestId('encrypted-list-placeholder')).toHaveTextContent("This message can't be decrypted");
    const plays = screen.getAllByRole('button', { name: /^Play / });
    fireEvent.click(plays[plays.length - 1]);
    expect(playAudio).toHaveBeenCalledOnce();
    const [track] = playAudio.mock.calls[0];
    expect(track).toMatchObject({ id: 'a1', kind: 'voice', duration: 4.2, encrypted: { file: encryptedFile('a1-f'), mimetype: 'audio/webm' } });
  });

  it('lists encrypted files with the decrypted name, size and caption and a placeholder for a message still waiting', () => {
    const file = listed('f1', 'file');
    decrypted('f1', fileContent({ file: encryptedFile('f1-f'), name: 'plan.pdf', mimetype: 'application/pdf', size: 4096 }, 'see page 2'), 'see page 2');
    const locked = listed('f22', 'file');
    states.set('f22', { kind: 'waiting' });

    wrap(<ProfileFilesPanel files={[file, locked] as unknown as ChatFile[]} />);

    const rows = screen.getAllByTestId('profile-file');
    expect(within(rows[0]).getByText('plan.pdf')).toBeInTheDocument();
    expect(within(rows[0]).getByText('see page 2')).toBeInTheDocument();
    expect(within(rows[1]).getByTestId('encrypted-list-placeholder')).toHaveTextContent('Waiting for the key for this message');
  });
});
