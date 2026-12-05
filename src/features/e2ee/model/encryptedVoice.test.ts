import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { audioPlayerState, encryptedTrack, playAudio, shownMedia, stopAudio } from '@/entities/message';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { voiceContent } from '@/shared/e2eeMedia/content';
import { encryptFile } from '@/shared/e2eeMedia/encryptedFile';
import { readWaveform } from '@/shared/lib/waveform';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, runtimes, sessionId, userId } from '../test/setupDevice';
import { decryptEnvelope, encryptText, type Envelope, type ReadResult } from './encryptedChats';
import { protectHistory } from './setup';

const playbackUrl = vi.hoisted(() => vi.fn());
const stored = vi.hoisted(() => new Map<string, Blob>());
vi.mock('@/shared/api/playbackUrl', async (original) => ({ ...await original<typeof import('@/shared/api/playbackUrl')>(), playbackUrl }));
vi.mock('@/shared/api/mediaCache', async (original) => ({
  ...await original<typeof import('@/shared/api/mediaCache')>(),
  acquireMedia: (url: string) => ({ promise: Promise.resolve(url.endsWith('/content') ? 'cipher:voice' : url), release: vi.fn() }),
}));

const anna = userId.slice(1, userId.indexOf(':'));
const benId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const ben = benId.slice(1, benId.indexOf(':'));
const benSession = 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21';
const chatId = '5f0c9a2e-7b3d-4e1f-a6c8-9d2b4e6f8a13';
const RATE = 8000;
const CONTENT = '/api/v2/attachments/0b8f5a8e-3c1d-4d8e-9a77-1f2e3d4c5b6a/content';

type Device = Awaited<ReturnType<typeof device>>;

const wav = (seconds: number) => {
  const count = Math.round(seconds * RATE);
  const view = new DataView(new ArrayBuffer(44 + count * 2));
  [...'RIFF'].forEach((char, index) => view.setUint8(index, char.charCodeAt(0)));
  view.setUint32(24, RATE, true);
  view.setUint32(40, count * 2, true);
  for (let index = 0; index < count; index += 1) view.setInt16(44 + index * 2, Math.round(Math.sin(index / 7) * 20000), true);
  return new Uint8Array(view.buffer);
};

class WavContext {
  async decodeAudioData(data: ArrayBuffer) {
    const view = new DataView(data);
    const samples = new Float32Array(view.getUint32(40, true) / 2).map((_, index) => view.getInt16(44 + index * 2, true) / 32768);
    return { duration: samples.length / view.getUint32(24, true), getChannelData: () => samples };
  }

  async close() {
    return undefined;
  }
}

const ready = async (server: FakeKeyServer, deviceId: string, owner: string) => {
  const created = await device(server, deviceId, owner);
  await protectHistory({ runtime: created.runtime, api: created.api, reauth: async () => { server.reauth(deviceId); } }, createRecoveryKey());
  const changed = vi.fn();
  const stop = created.runtime.subscribeKeys(changed);
  created.runtime.requestSync();
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  stop();
  return created;
};

const readSoon = async (reader: Device, senderId: string, messageId: string, envelope: Envelope) => {
  let result: ReadResult = { kind: 'waiting' };
  await vi.waitFor(async () => {
    reader.runtime.requestSync();
    result = await decryptEnvelope(reader.runtime, reader.api.send, { chatId, senderId, messageId, sentAt: '2026-12-05T10:00:00Z', envelope });
    expect(result.kind).toBe('text');
  });
  return result;
};

describe('encrypted voice messages between two devices', () => {
  beforeAll(async () => {
    await initAsync();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    stopAudio();
    vi.unstubAllGlobals();
    stored.clear();
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });

  it('sends a recorded voice message that the other member decrypts and plays from memory', async () => {
    vi.stubGlobal('AudioContext', WavContext);
    const server = new FakeKeyServer();
    const annaDevice = await ready(server, sessionId, userId);
    const benDevice = await ready(server, benSession, benId);
    const recording = new File([wav(1.5)], 'voice.wav', { type: 'audio/wav' });

    const measured = await readWaveform(recording);
    const { ciphertext, info } = await encryptFile(recording);
    stored.set('cipher:voice', ciphertext);
    const content = voiceContent({
      file: { url: 'att-voice', ...info }, name: recording.name, mimetype: recording.type, size: recording.size,
      duration: Math.round(measured!.duration * 1000), waveform: measured!.peaks.map((peak) => Math.round(peak * 255)),
    });
    const { envelope } = await encryptText(annaDevice.runtime, annaDevice.api.send, chatId, [ben], { body: content.body, content: { ...content } });
    expect(JSON.stringify(envelope)).not.toContain(info.key.k);
    expect(server.calls.some((call) => call.body.includes(info.key.k))).toBe(false);

    const result = await readSoon(benDevice, anna, 'm-voice', envelope) as ReadResult;
    expect(result.kind).toBe('text');
    const received = result.kind === 'text' && result.content ? result.content : {};
    const message = { content: { attachment_id: 'att-voice', kind: 'voice' as const, file_url: CONTENT, file_name: '', file_type: 'voice', file_size: ciphertext.size } };
    const [shown] = shownMedia(message, received);
    expect(shown.voice).toBe(true);
    expect(shown.item.info['io.messenger.waveform']).toHaveLength(64);
    expect(Math.abs((shown.item.info.duration ?? 0) - 1500)).toBeLessThanOrEqual(100);

    const objectUrls = new Map<string, Blob>();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const blob = stored.get(url);
      return new Response(blob ? await blob.arrayBuffer() : null, { status: blob ? 200 : 404 });
    }));
    vi.stubGlobal('URL', Object.assign(URL, {
      createObjectURL: (blob: Blob) => { const url = `blob:played-${objectUrls.size}`; objectUrls.set(url, blob); return url; },
      revokeObjectURL: () => undefined,
    }));
    const sources: string[] = [];
    const setter = vi.spyOn(HTMLMediaElement.prototype, 'src', 'set').mockImplementation((value: string) => { sources.push(value); });
    playAudio(encryptedTrack('m-voice', shown, { voice: 'Voice message', sender: 'Anna' })!);
    await vi.waitFor(() => expect(sources.some((source) => objectUrls.has(source))).toBe(true));
    setter.mockRestore();

    const played = objectUrls.get(sources.find((source) => objectUrls.has(source))!)!;
    expect(new Uint8Array(await played.arrayBuffer())).toEqual(new Uint8Array(await recording.arrayBuffer()));
    expect(audioPlayerState().track).toMatchObject({ id: 'm-voice', kind: 'voice', title: 'Anna · Voice message' });
    expect(playbackUrl).not.toHaveBeenCalled();
  });
});
