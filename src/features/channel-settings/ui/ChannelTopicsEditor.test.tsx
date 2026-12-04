import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from '@/shared/ui/sonner';
import { ChannelTopicsEditor } from './ChannelTopicsEditor';

vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en: translations } = await import('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations }) };
});
vi.mock('@/shared/ui/sonner', () => ({ toast: vi.fn() }));

const state = vi.hoisted(() => ({
  details: { chat_id: '42', public_name: 'rustnews', category: 'tech', tags: ['rust'] } as Record<string, unknown>,
  update: vi.fn(),
}));
vi.mock('@/entities/chat', () => ({ useGetGroupDetailsQuery: () => ({ data: state.details }) }));
vi.mock('../api/channelSettingsApi', () => ({ useUpdateChannelSettingsMutation: () => [state.update, { isLoading: false }] }));

const ok = () => ({ unwrap: () => Promise.resolve() });
const fail = (error: unknown) => ({ unwrap: () => Promise.reject(error) });

beforeEach(() => {
  vi.clearAllMocks();
  state.details = { chat_id: '42', public_name: 'rustnews', category: 'tech', tags: ['rust'] };
  state.update.mockReturnValue(ok());
});

describe('ChannelTopicsEditor', () => {
  it('shows the saved category and tags and saves a new category with cleaned tags', async () => {
    render(<ChannelTopicsEditor chatId="42" />);
    expect(screen.getByRole('radio', { name: 'Tech' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('channel-topics-save')).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Science' }));
    fireEvent.change(screen.getByTestId('channel-tag-input'), { target: { value: '#Game Dev' } });
    fireEvent.submit(screen.getByTestId('channel-tag-input').closest('form') as HTMLFormElement);
    expect(screen.getAllByTestId('channel-tag').map((item) => item.textContent)).toEqual(['rust', 'gamedev']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag rust' }));
    fireEvent.click(screen.getByTestId('channel-topics-save'));
    expect(state.update).toHaveBeenCalledWith({ chatId: '42', category: 'science', tags: ['gamedev'] });
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Category and tags saved'));
  });

  it('adds the tag still in the box when saving and removes the category', () => {
    render(<ChannelTopicsEditor chatId="42" />);
    fireEvent.click(screen.getByRole('radio', { name: 'None' }));
    fireEvent.change(screen.getByTestId('channel-tag-input'), { target: { value: 'Systems' } });
    fireEvent.click(screen.getByTestId('channel-topics-save'));
    expect(state.update).toHaveBeenCalledWith({ chatId: '42', category: null, tags: ['rust', 'systems'] });
  });

  it('adds tags typed or pasted with commas and keeps the text after the last comma', () => {
    render(<ChannelTopicsEditor chatId="42" />);
    const input = screen.getByTestId('channel-tag-input');
    fireEvent.change(input, { target: { value: 'Systems, #Go,rust,wasm' } });
    expect(screen.getAllByTestId('channel-tag').map((item) => item.textContent)).toEqual(['rust', 'systems', 'go']);
    expect(input).toHaveValue('wasm');
    fireEvent.change(input, { target: { value: 'wasm,' } });
    expect(screen.getAllByTestId('channel-tag')).toHaveLength(4);
    expect(input).toHaveValue('');
  });

  it('stops at five tags and refuses a tag without letters or digits', () => {
    state.details = { ...state.details, tags: ['a', 'b', 'c', 'd'] };
    render(<ChannelTopicsEditor chatId="42" />);
    const input = screen.getByTestId('channel-tag-input');
    fireEvent.change(input, { target: { value: '!!' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);
    expect(screen.getByText('A tag has 1 to 24 letters or digits.')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'e' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);
    expect(screen.getAllByTestId('channel-tag')).toHaveLength(5);
    expect(input).toBeDisabled();
  });

  it('shows the server refusing a blocked tag', async () => {
    state.update.mockReturnValue(fail({ status: 422, data: { code: 'validation_failed', errors: [{ field: '', message: 'a tag is not allowed' }] } }));
    render(<ChannelTopicsEditor chatId="42" />);
    fireEvent.change(screen.getByTestId('channel-tag-input'), { target: { value: 'badword' } });
    fireEvent.click(screen.getByTestId('channel-topics-save'));
    expect(await screen.findByRole('alert')).toHaveTextContent('One of these tags is not allowed. Remove it and try again.');
  });

  it('asks for a public name first on a private channel', () => {
    state.details = { chat_id: '42', public_name: null, category: null, tags: [] };
    render(<ChannelTopicsEditor chatId="42" />);
    expect(screen.getByTestId('channel-topics-needs-public')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'News' })).toBeDisabled();
    expect(screen.getByTestId('channel-tag-input')).toBeDisabled();
  });
});
