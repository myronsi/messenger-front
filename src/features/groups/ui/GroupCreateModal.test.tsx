import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import GroupCreateModal from './GroupCreateModal';

const text = en.groupCreate;
vi.mock('@/shared/contexts/LanguageContext', async () => {
  const { en } = await vi.importActual<typeof import('@/shared/lang/en')>('@/shared/lang/en');
  return { useLanguage: () => ({ language: 'en', translations: en }) };
});
vi.mock('@/shared/ui/AuthenticatedImage', () => ({ AuthenticatedImage: (props: { alt?: string }) => <img alt={props.alt} /> }));
vi.mock('@/entities/user', () => ({ useSearchUsersQuery: () => ({ data: undefined, isFetching: false }) }));
vi.mock('@/entities/chat', () => ({
  useGetOneOnOneChatsQuery: () => ({ data: { chats: [
    { id: 1, interlocutor_id: 101, interlocutor_name: 'mailen', interlocutor_display_name: 'Mai' },
    { id: 2, interlocutor_name: 'alex', interlocutor_display_name: 'Alex' },
  ] } }),
}));

const SystemBack = () => {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>system back</button>;
};

describe('GroupCreateModal', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('closes with the back button on a phone and plays its exit animation', () => {
    vi.stubGlobal('innerWidth', 390);
    const onClose = vi.fn();
    const tree = (closing: boolean) => (
      <MemoryRouter><GroupCreateModal currentUsername="me" onClose={onClose} onCreate={vi.fn()} closing={closing} /><SystemBack /></MemoryRouter>
    );
    const view = render(tree(false));
    expect(screen.getByTestId('group-create')).not.toHaveClass('is-closing');
    act(() => screen.getByText('system back').click());
    expect(onClose).toHaveBeenCalledOnce();
    view.rerender(tree(true));
    expect(screen.getByTestId('group-create')).toHaveClass('is-closing');
  });

  it('creates a group from one screen with chips and a selected count', async () => {
    const onCreate = vi.fn();
    render(<GroupCreateModal currentUsername="me" onClose={vi.fn()} onCreate={onCreate} />);
    const create = screen.getByRole('button', { name: text.create });
    expect(create).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText(text.groupNamePlaceholder), { target: { value: 'Weekend plans' } });
    expect(screen.getByText('W')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Mai/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Alex/ }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Mai/ })).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Remove Alex' }));
    expect(screen.getByText('1 selected')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: new RegExp(text.addDescription) }));
    fireEvent.change(screen.getByLabelText(text.description), { target: { value: 'Hiking' } });
    fireEvent.click(create);
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({
      groupName: 'Weekend plans', description: 'Hiking', participants: ['mailen'],
    })));
  });

  it('creates a channel without subscribers and sends its mode', async () => {
    const onCreate = vi.fn();
    render(<GroupCreateModal mode="channel" currentUsername="me" onClose={vi.fn()} onCreate={onCreate} />);
    expect(screen.getByTestId('channel-create')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: en.channels.createTitle }).length).toBeGreaterThan(0);
    expect(screen.getByText(en.channels.addSubscribers)).toBeInTheDocument();
    expect(screen.getByText(en.channels.subscribersOptional)).toBeInTheDocument();
    const create = screen.getByRole('button', { name: en.channels.create });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText(en.channels.channelNamePlaceholder), { target: { value: 'Release notes' } });
    expect(create).toBeEnabled();
    fireEvent.click(create);
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({
      groupName: 'Release notes', participants: [], mode: 'channel',
    })));
  });

  it('limits the name and description to what the server accepts', () => {
    render(<GroupCreateModal currentUsername="me" onClose={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.getByPlaceholderText(text.groupNamePlaceholder)).toHaveAttribute('maxLength', '64');
    fireEvent.click(screen.getByRole('button', { name: new RegExp(text.addDescription) }));
    expect(screen.getByLabelText(text.description)).toHaveAttribute('maxLength', '500');
  });
});

describe('GroupCreateModal group type (H2)', () => {
  const option = (label: string) => screen.getAllByRole('radio').find((radio) => radio.closest('label')?.textContent?.includes(label)) as HTMLInputElement;
  const named = async (onCreate: React.ComponentProps<typeof GroupCreateModal>['onCreate'], props: Partial<React.ComponentProps<typeof GroupCreateModal>> = {}) => {
    render(<GroupCreateModal currentUsername="me" onClose={vi.fn()} onCreate={onCreate} {...props} />);
    fireEvent.change(screen.getByPlaceholderText(text.groupNamePlaceholder), { target: { value: 'Book club' } });
  };

  it('pre-selects the encrypted type and says that people without setup get an invitation', async () => {
    const onCreate = vi.fn();
    await named(onCreate, { canEncrypt: true });
    const encrypted = option(text.encryptedType);
    expect(encrypted).toBeChecked();
    expect(screen.queryByTestId('group-invite-hint')).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: /Mai/ }));
    expect(screen.getByTestId('group-invite-hint')).toHaveTextContent(text.inviteHint);
    fireEvent.click(screen.getByRole('button', { name: text.create }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ participants: ['mailen'], encrypted: true })));

    fireEvent.click(option(text.largeType));
    expect(screen.queryByTestId('group-invite-hint')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: text.create }));
    await waitFor(() => expect(onCreate).toHaveBeenLastCalledWith(expect.objectContaining({ encrypted: false })));
  });

  it('says so only when a picked person may have no setup', async () => {
    const checkSetup = vi.fn(async (ids: readonly string[]) => ids.filter((id) => id !== '101'));
    await named(vi.fn(), { canEncrypt: true, checkSetup });
    fireEvent.click(screen.getByRole('checkbox', { name: /Mai/ }));
    await waitFor(() => expect(checkSetup).toHaveBeenLastCalledWith(['101']));
    expect(screen.queryByTestId('group-invite-hint')).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: /Alex/ }));
    expect(await screen.findByTestId('group-invite-hint')).toHaveTextContent(text.inviteHint);
    expect(checkSetup).toHaveBeenLastCalledWith(['101', '-2']);
  });

  it('keeps the hint when the check fails', async () => {
    await named(vi.fn(), { canEncrypt: true, checkSetup: vi.fn(async () => { throw new TypeError('offline'); }) });
    fireEvent.click(screen.getByRole('checkbox', { name: /Mai/ }));
    expect(await screen.findByTestId('group-invite-hint')).toBeInTheDocument();
  });

  it('offers only the large group until this device has finished setup', async () => {
    const onCreate = vi.fn();
    await named(onCreate, { canEncrypt: false });
    expect(option(text.encryptedType)).toBeDisabled();
    expect(screen.getByText(text.setupFirst)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Mai/ }));
    fireEvent.click(screen.getByRole('button', { name: text.create }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ encrypted: false })));
  });

  it('shows no choice for channels or without end-to-end encryption', () => {
    const { unmount } = render(<GroupCreateModal mode="channel" currentUsername="me" onClose={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.queryByTestId('group-type')).toBeNull();
    unmount();
    render(<GroupCreateModal currentUsername="me" onClose={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.queryByTestId('group-type')).toBeNull();
  });
});
