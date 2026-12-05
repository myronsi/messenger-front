import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EncryptedFile } from '@/shared/e2eeMedia/encryptedFile';

const session = vi.hoisted(() => ({ token: 'token-a' as string | null }));
const playbackUrl = vi.hoisted(() => vi.fn(async () => 'https://media.test/stream'));
const acquireDecryptedMedia = vi.hoisted(() => vi.fn(() => ({ promise: Promise.resolve('blob:decrypted-voice'), release: vi.fn() })));
vi.mock('@/shared/api/mediaCache', () => ({ isProtectedMedia: () => true, acquireMedia: vi.fn(() => ({ promise: Promise.resolve('blob:plain'), release: vi.fn() })), keepOfflineCopy: vi.fn() }));
vi.mock('@/shared/api/playbackUrl', async (original) => ({ ...await original<typeof import('@/shared/api/playbackUrl')>(), playbackUrl, forgetPlaybackUrl: vi.fn() }));
vi.mock('@/shared/e2eeMedia/decryptedMedia', () => ({ acquireDecryptedMedia }));
vi.mock('@/shared/lib/remoteSongTags', () => ({ readRemoteSongTags: vi.fn(async () => ({})) }));
vi.mock('@/shared/auth/session', () => ({ getAccessToken: () => session.token, subscribeToAccessToken: () => () => undefined }));
vi.mock('@/shared/auth/tokenClaims', () => ({ getTokenSubject: (token: string | null) => (token ? `user-${token}` : null) }));

const KEY = 'k'.repeat(43);
const file: EncryptedFile = {
  url: 'att-1', key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: KEY },
  iv: 'AAAAAAAAAAAAAAAAAAAAAA', hashes: { sha256: 'h'.repeat(43) }, v: 'v2',
};
const CONTENT = '/api/v2/attachments/0b8f5a8e-3c1d-4d8e-9a77-1f2e3d4c5b6a/content';
const secretSong = { id: 'e1', src: CONTENT, title: 'secret-demo-tape', kind: 'music' as const, duration: 30, encrypted: { file, mimetype: 'audio/mpeg' } };
const plainSong = { id: 'p1', src: '/p1.mp3', title: 'Plain song', kind: 'music' as const, duration: 200 };
const load = async () => ({ player: await import('./audioPlayer'), saver: await import('./audioSession') });
const stored = () => JSON.stringify({ ...localStorage });

beforeAll(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
});

describe('encrypted audio playback', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    localStorage.clear();
    vi.resetModules();
    playbackUrl.mockClear();
    acquireDecryptedMedia.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('decrypts the file in memory and never asks for a playback token', async () => {
    const sources: string[] = [];
    const setter = vi.spyOn(HTMLMediaElement.prototype, 'src', 'set').mockImplementation((value: string) => { sources.push(value); });
    const { player } = await load();
    player.playAudio(secretSong);
    await vi.advanceTimersByTimeAsync(10);

    expect(acquireDecryptedMedia).toHaveBeenCalledWith(expect.stringMatching(/\/attachments\/0b8f5a8e-3c1d-4d8e-9a77-1f2e3d4c5b6a\/content$/), file, 'audio/mpeg');
    expect(sources).toContain('blob:decrypted-voice');
    expect(playbackUrl).not.toHaveBeenCalled();
    player.stopAudio();
    setter.mockRestore();
  });

  it('keeps the file key and the decrypted name out of the saved player session and the play history', async () => {
    const { player, saver } = await load();
    const stop = saver.startAudioSession();
    player.playAudio(plainSong, [secretSong]);
    await vi.advanceTimersByTimeAsync(10);
    player.playNextAudio();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(player.audioPlayerState().track?.id).toBe('e1');
    expect(stored()).not.toContain(KEY);
    expect(stored()).not.toContain('secret-demo-tape');

    player.playAudio(plainSong, [secretSong]);
    await vi.advanceTimersByTimeAsync(5_000);
    const saved = JSON.parse(localStorage.getItem('audio_session:user-token-a') ?? 'null') as { list: { id: string }[] } | null;
    expect(saved?.list.map((track) => track.id)).toEqual(['p1']);
    expect(stored()).not.toContain(KEY);
    stop();
    player.stopAudio();
  });
});
