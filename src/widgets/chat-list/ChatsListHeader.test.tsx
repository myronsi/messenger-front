import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import ChatsListHeader from './ChatsListHeader';

const mobile = vi.hoisted(() => ({ value: false }));
vi.mock('@/shared/hooks/use-mobile', () => ({ useIsMobile: () => mobile.value }));
const touch = vi.hoisted(() => ({ value: false }));
vi.mock('@/shared/hooks/useCanScanQr', () => ({ useCanScanQr: () => touch.value }));
vi.mock('@/shared/ui/AuthenticatedImage', () => ({ AuthenticatedImage: () => null }));

const t = en.appShell;
const setup = () => {
  const handlers = { onOpenSearch: vi.fn(), onNewGroup: vi.fn(), onScanQr: vi.fn() };
  render(<ChatsListHeader translations={en} {...handlers} />);
  return handlers;
};

const SystemBack = () => {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>system back</button>;
};

describe('ChatsListHeader', () => {
  it('closes the New sheet with the back button on a phone', async () => {
    mobile.value = true;
    const width = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    render(<MemoryRouter><ChatsListHeader translations={en} onOpenSearch={vi.fn()} onNewGroup={vi.fn()} onScanQr={vi.fn()} /><SystemBack /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: t.newMenuLabelNoQr }));
    expect(await screen.findByTestId('new-action-sheet')).toBeInTheDocument();
    act(() => screen.getByText('system back').click());
    await vi.waitFor(() => expect(screen.queryByTestId('new-action-sheet')).not.toBeInTheDocument());
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  });

  beforeEach(() => { mobile.value = false; touch.value = false; });

  it('uses the shared tab header with the Chats title and no avatar button', () => {
    setup();
    expect(screen.getByTestId('tab-header')).toHaveTextContent(en.chats);
    expect(screen.queryByRole('button', { name: t.openSettings })).not.toBeInTheDocument();
  });

  it('offers new chat and new group but no QR scanner from the New menu on desktop', async () => {
    const handlers = setup();
    fireEvent.keyDown(screen.getByRole('button', { name: t.newMenuLabelNoQr }), { key: 'Enter' });
    expect(await screen.findByRole('menuitem', { name: new RegExp(t.newChat) })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: new RegExp(t.scanQr) })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(t.newGroup) }));
    expect(handlers.onNewGroup).toHaveBeenCalledOnce();
    fireEvent.keyDown(screen.getByRole('button', { name: t.newMenuLabelNoQr }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(t.newChat) }));
    expect(handlers.onOpenSearch).toHaveBeenCalledOnce();
  });

  it('offers New channel right after New group when the server supports channels', async () => {
    const onNewChannel = vi.fn();
    render(<ChatsListHeader translations={en} onOpenSearch={vi.fn()} onNewGroup={vi.fn()} onNewChannel={onNewChannel} onScanQr={vi.fn()} />);
    fireEvent.keyDown(screen.getByRole('button', { name: t.newMenuLabelNoQr }), { key: 'Enter' });
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual([
      `${t.newChat}${t.newChatHint}`, `${t.newGroup}${t.newGroupHint}`, `${en.channels.newChannel}${en.channels.newChannelHint}`,
    ]);
    fireEvent.click(items[2]);
    expect(onNewChannel).toHaveBeenCalledOnce();
  });

  it('offers no New channel without a handler', async () => {
    setup();
    fireEvent.keyDown(screen.getByRole('button', { name: t.newMenuLabelNoQr }), { key: 'Enter' });
    await screen.findByRole('menuitem', { name: new RegExp(t.newGroup) });
    expect(screen.queryByRole('menuitem', { name: new RegExp(en.channels.newChannel) })).not.toBeInTheDocument();
  });

  it('offers the QR scanner on touch devices', async () => {
    touch.value = true;
    const handlers = setup();
    fireEvent.keyDown(screen.getByRole('button', { name: t.newMenuLabel }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(t.scanQr) }));
    expect(handlers.onScanQr).toHaveBeenCalledOnce();
  });

  it('uses a round New button on phones', () => {
    mobile.value = true;
    touch.value = true;
    setup();
    const button = screen.getByRole('button', { name: t.newMenuLabel });
    expect(button).not.toHaveTextContent(t.newAction);
  });

  it('slides the New sheet up with a grip and runs the picked action', async () => {
    mobile.value = true;
    const { onNewGroup } = setup();
    fireEvent.click(screen.getByRole('button', { name: t.newMenuLabelNoQr }));
    const sheet = await screen.findByTestId('new-action-sheet');
    expect(sheet).toHaveAttribute('data-state', 'open');
    expect(sheet).not.toHaveStyle({ animation: 'none' });
    expect(sheet.querySelector('.rounded-full.h-1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(t.newGroup) }));
    expect(onNewGroup).toHaveBeenCalled();
  });
});

