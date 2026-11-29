import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ChannelFooter from './ChannelFooter';

const mute = vi.hoisted(() => ({ value: null as null | { forever: boolean }, setMute: vi.fn() }));
vi.mock('@/features/chat-mute', () => ({ useChatMute: () => ({ mute: mute.value, busy: false, setMute: mute.setMute }) }));
vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en } = await vi.importActual<typeof import('@/shared/lang/en')>('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations: en }) };
});

describe('ChannelFooter', () => {
  beforeEach(() => {
    mute.value = null;
    mute.setMute.mockReset().mockResolvedValue(undefined);
  });

  it('mutes the channel with one tap', async () => {
    render(<ChannelFooter chatId="31" />);
    fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
    await waitFor(() => expect(mute.setMute).toHaveBeenCalledWith('forever'));
  });

  it('unmutes a muted channel', async () => {
    mute.value = { forever: true };
    render(<ChannelFooter chatId="31" />);
    fireEvent.click(screen.getByRole('button', { name: 'Unmute' }));
    await waitFor(() => expect(mute.setMute).toHaveBeenCalledWith('off'));
  });

  it('marks the button when muting fails', async () => {
    mute.setMute.mockRejectedValue(new Error('offline'));
    render(<ChannelFooter chatId="31" />);
    fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Mute' })).toHaveClass('text-destructive'));
  });
});
