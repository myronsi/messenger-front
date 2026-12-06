import { initAsync } from '@matrix-org/matrix-sdk-crypto-wasm';
import { renderHook } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { decryptedText, envelopeOf, useChatFormatters, type ChatLastMessage, type Message } from '@/entities/message';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { encryptText, envelopeText, peekEnvelope, resetEncryptedTextCache, setEncryptedTextProvider, type Envelope } from '@/shared/lib/encryptedText';
import { FakeKeyServer } from '../test/fakeKeyServer';
import { device, runtimes, sessionId, userId } from '../test/setupDevice';
import type { SessionModule } from './runtimeLoader';
import { protectHistory } from './setup';
import { createTextProvider } from './textProvider';

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations, setLanguage: () => {} }) };
});

const benId = '@7c1d4e55-8a2b-4f3c-b1e6-2d9a6c4b8f21:messenger';
const benSession = 'b2e5d3c7-1f8c-4c9b-8d4e-7f6a5b4c3d21';
const anna = userId.slice(1, userId.indexOf(':'));
const ben = benId.slice(1, benId.indexOf(':'));
const chatId = '5f0c9a2e-7b3d-4e1f-a6c8-9d2b4e6f8a13';
const otherChat = '6a1d0b3f-8c4e-4f20-b7d9-0e3c5f7a9b24';
const WAIT = { timeout: 15_000, interval: 50 };

type Device = Awaited<ReturnType<typeof device>>;

const providerOf = (owner: Device) => createTextProvider(async () => ({ runtime: owner.runtime }) as unknown as SessionModule, owner.api);

const protect = async (server: FakeKeyServer, deviceId: string, owner: string) => {
  const created = await device(server, deviceId, owner);
  await protectHistory({ runtime: created.runtime, api: created.api, reauth: async () => { server.reauth(deviceId); } }, createRecoveryKey());
  return created;
};

const message = (id: string, chat: string, envelope: Envelope, sender = anna) => ({
  id, chat_id: chat, sender_id: sender, sender: 'Anna', content: '', type: 'message', timestamp: '2026-12-05T20:00:00Z', encrypted: envelope,
}) as unknown as Message;

const chatPreview = (last: Message) => {
  const { result } = renderHook(() => useChatFormatters(ben));
  return result.current.getLastMessagePreview(last as unknown as ChatLastMessage);
};

let pump = () => undefined as void;

const shown = async (item: Message) => vi.waitFor(() => {
  pump();
  const state = envelopeText(envelopeOf(item)!);
  expect(state.kind === 'reading' || state.kind === 'waiting').toBe(false);
  return state;
}, WAIT);

describe('replayed envelopes', () => {
  beforeAll(async () => {
    await initAsync();
  });

  afterEach(async () => {
    setEncryptedTextProvider(null);
    resetEncryptedTextCache();
    pump = () => undefined;
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.stop()));
  });

  const sealedByAnna = async (body: string) => {
    const server = new FakeKeyServer();
    const annaDevice = await protect(server, sessionId, userId);
    const benDevice = await protect(server, benSession, benId);
    const { envelope } = await providerOf(annaDevice).encrypt({ chatId, memberIds: [ben], body });
    setEncryptedTextProvider(providerOf(benDevice));
    pump = () => benDevice.runtime.requestSync();
    return envelope;
  };

  it('shows the text once and "can\'t be decrypted" under a second id or in another chat, in the list and the chat list', async () => {
    const envelope = await sealedByAnna('only once');
    const original = message('m1', chatId, envelope);

    expect(await shown(original)).toMatchObject({ kind: 'text', text: 'only once' });
    expect(chatPreview(original)).toBe('only once');

    for (const replay of [message('m2', chatId, envelope), message('m1', otherChat, envelope), message('m3', otherChat, envelope)]) {
      expect(await shown(replay)).toEqual({ kind: 'failed' });
      expect(decryptedText(replay)).toBeNull();
      expect(chatPreview(replay)).toBe("This message can't be decrypted");
    }
    expect(decryptedText(original)).toBe('only once');
  }, 60_000);

  it('binds an envelope to the first id it is read under, even before its own message', async () => {
    const envelope = await sealedByAnna('first wins');

    expect(await shown(message('replay', chatId, envelope))).toMatchObject({ kind: 'text', text: 'first wins' });
    expect(await shown(message('m1', chatId, envelope))).toEqual({ kind: 'failed' });
  }, 60_000);

  it('still opens a request message as the first message of the accepted chat after its preview was read', async () => {
    const envelope = await sealedByAnna('may I write you?');
    const preview = { chatId, senderId: anna, messageId: 'request-9', sentAt: '2026-12-05T19:00:00Z', envelope };

    await vi.waitFor(async () => {
      pump();
      expect(await peekEnvelope(preview)).toMatchObject({ kind: 'text', text: 'may I write you?' });
    }, WAIT);
    expect(await peekEnvelope(preview)).toMatchObject({ kind: 'text', text: 'may I write you?' });

    const accepted = message('m1', chatId, envelope);
    expect(await shown(accepted)).toMatchObject({ kind: 'text', text: 'may I write you?' });
    expect(decryptedText(accepted)).toBe('may I write you?');
  }, 60_000);

  it('shows an own send under the id of its echo, and nowhere else', async () => {
    const server = new FakeKeyServer();
    const annaDevice = await protect(server, sessionId, userId);
    await protect(server, benSession, benId);
    setEncryptedTextProvider(providerOf(annaDevice));

    const { envelope } = await encryptText({ chatId, memberIds: [ben], body: 'sent by me' });

    expect(envelopeText(envelopeOf(message('m9', chatId, envelope))!)).toMatchObject({ kind: 'text', text: 'sent by me' });
    expect(await shown(message('m10', chatId, envelope))).toEqual({ kind: 'failed' });
  }, 60_000);
});
