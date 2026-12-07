import { Component, type ReactNode } from 'react';
import { render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  encryptText, envelopeText, OWN_SENDS_MAX, resetEncryptedTextCache, setEncryptedTextProvider, useEnvelopeText, type EncryptedTextProvider,
  type EnvelopeToRead,
} from './encryptedText';

const envelopeOf = (ciphertext: string) => ({ algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext, session_id: 's', sender_key: 'k', device_id: 'd' });
const FRANKING_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

const provider = (): EncryptedTextProvider & { read: ReturnType<typeof vi.fn> } => {
  let sent = 0;
  return {
    ownUserId: () => 'anna',
    encrypt: vi.fn(async () => {
      sent += 1;
      return { envelope: envelopeOf(`own-${sent}`), frankingKey: FRANKING_KEY, frankingCommitment: 'c' };
    }),
    read: vi.fn(async () => ({ kind: 'waiting' }) as const),
    subscribe: () => () => undefined,
  };
};

const ownRead = (n: number, messageId = `m${n}`): EnvelopeToRead => ({ chatId: 'chat', senderId: 'anna', messageId, envelope: envelopeOf(`own-${n}`) });

class Swallow extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

const ReadsThenFails = ({ read }: { read: EnvelopeToRead }) => {
  useEnvelopeText(read);
  throw new Error('render abandoned');
};

afterEach(() => {
  setEncryptedTextProvider(null);
  resetEncryptedTextCache();
  vi.restoreAllMocks();
});

it('keeps at most the newest own sends that never came back', async () => {
  setEncryptedTextProvider(provider());
  for (let n = 1; n <= OWN_SENDS_MAX + 1; n += 1) await encryptText({ chatId: 'chat', memberIds: ['ben'], body: `text ${n}` });

  expect(envelopeText(ownRead(1))).toEqual({ kind: 'reading' });
  expect(envelopeText(ownRead(OWN_SENDS_MAX + 1))).toMatchObject({ kind: 'text', text: `text ${OWN_SENDS_MAX + 1}` });
});

it('binds nothing while rendering, so a render that never commits leaves the message free', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  setEncryptedTextProvider(provider());
  await encryptText({ chatId: 'chat', memberIds: ['ben'], body: 'hello' });

  render(<Swallow><ReadsThenFails read={ownRead(1, 'temp')} /></Swallow>);

  expect(envelopeText(ownRead(1, 'm1'))).toMatchObject({ kind: 'text', text: 'hello' });
});
