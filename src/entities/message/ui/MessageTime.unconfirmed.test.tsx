import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import type { Message } from '../model/types';
import MessageTime from './MessageTime';

const state = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('../model/encryptedMessage', () => ({ useMessageEnvelope: () => state.value }));

const envelope = { algorithm: 'm.megolm.v1.aes-sha2' as const, ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' };
const message = { id: '42', read_by: [], encrypted: envelope, timestamp: '2026-12-07T00:00:00Z' } as unknown as Message;
const renderTime = (value: Message = message, interactive = true, onClick = vi.fn()) => render(
  <div onClick={onClick}>
    <MessageTime message={value} time="10:00" isMine={false} isGroup={false} isUploading={false} userId="1" translations={en} interactive={interactive} />
  </div>,
);

describe('the unconfirmed sender icon next to the time', () => {
  beforeEach(() => {
    state.value = { kind: 'text', text: 'hi', confirmed: false };
  });

  it('shows an icon with the old line as its name and keeps the explanation closed', () => {
    renderTime();
    const icon = screen.getByTestId('encrypted-unconfirmed');
    expect(icon).toHaveAccessibleName(en.encryptedUnconfirmed);
    expect(icon.nextElementSibling).toHaveTextContent('10:00');
    expect(screen.queryByText(en.encryptedUnconfirmedHint)).not.toBeInTheDocument();
  });

  it('opens the explanation on hover and closes it when the pointer leaves', async () => {
    const user = userEvent.setup();
    renderTime();
    await user.hover(screen.getByTestId('encrypted-unconfirmed'));
    expect(await screen.findByText(en.encryptedUnconfirmedHint)).toBeInTheDocument();
    await user.unhover(screen.getByTestId('encrypted-unconfirmed'));
    expect(screen.queryByText(en.encryptedUnconfirmedHint)).not.toBeInTheDocument();
  });

  it('opens the explanation on keyboard focus and closes it on blur', async () => {
    const user = userEvent.setup();
    renderTime();
    await user.tab();
    expect(screen.getByTestId('encrypted-unconfirmed')).toHaveFocus();
    expect(await screen.findByText(en.encryptedUnconfirmedHint)).toBeInTheDocument();
    await user.tab();
    expect(screen.queryByText(en.encryptedUnconfirmedHint)).not.toBeInTheDocument();
  });

  it('opens the explanation on a tap without passing the tap to the message', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    renderTime(message, true, onClick);
    await user.pointer({ keys: '[TouchA]', target: screen.getByTestId('encrypted-unconfirmed') });
    expect(await screen.findByText(en.encryptedUnconfirmedHint)).toBeInTheDocument();
    expect(onClick).not.toHaveBeenCalled();
  });

  it('only reserves the space in the hidden copy of the time', () => {
    renderTime(message, false);
    expect(screen.queryByTestId('encrypted-unconfirmed')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([
    ['a confirmed sender', { kind: 'text', text: 'hi', confirmed: true }],
    ['a message still waiting for its key', { kind: 'waiting' }],
    ['a message from an unverified device', { kind: 'unverified' }],
    ['a message that cannot be decrypted', { kind: 'failed' }],
  ])('shows no icon for %s', (_name, value) => {
    state.value = value;
    renderTime();
    expect(screen.queryByTestId('encrypted-unconfirmed')).not.toBeInTheDocument();
  });

  it.each([
    ['a location', { msgtype: 'm.location', lat: 1, lon: 2 }],
    ['a contact', { msgtype: 'io.messenger.contact', user_id: '7' }],
    ['a sticker', { msgtype: 'io.messenger.sticker', sticker_id: '3' }],
    ['a file', { msgtype: 'm.file', url: 'u' }],
  ])('shows the icon for %s read with forwarded keys', (_name, content) => {
    state.value = { kind: 'text', text: '', confirmed: false, content };
    renderTime();
    expect(screen.getByTestId('encrypted-unconfirmed')).toBeInTheDocument();
  });

  it('shows no icon for a plain message', () => {
    renderTime({ ...message, encrypted: undefined });
    expect(screen.queryByTestId('encrypted-unconfirmed')).not.toBeInTheDocument();
  });
});
