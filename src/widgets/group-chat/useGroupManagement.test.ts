import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import type { GroupDetails, GroupProfileConfirmState } from './GroupProfileTypes';
import type { GroupTranslations } from './groupChatTypes';
import { useGroupManagement } from './useGroupManagement';

const authFetch = vi.hoisted(() => vi.fn());
vi.mock('@/shared/auth/session', () => ({ authFetch }));
vi.mock('@/features/profile', () => ({ setGroupBackground: vi.fn() }));
const undoToast = vi.hoisted(() => vi.fn());
vi.mock('@/shared/ui/undoToast', () => ({ showUndoToast: undoToast }));
vi.mock('@/features/chat-cleanup', () => ({ hideChatUntilUndo: vi.fn(), showChatAgain: vi.fn() }));

const setup = (role: string) => {
  const setGroupConfirm = vi.fn();
  const onBack = vi.fn();
  const setModal = vi.fn();
  const applyGroupDetails = vi.fn();
  const refreshGroupDetails = vi.fn();
  const { result } = renderHook(() => useGroupManagement({
    chatId: '31', token: 't', groupForm: { name: 'Team', description: '' }, setModal,
    translations: en as unknown as GroupTranslations, setIsSavingGroup: vi.fn(), applyGroupDetails,
    participantInput: '', setParticipantInput: vi.fn(), refreshGroupDetails, setGroupConfirm,
    groupDetails: { name: 'Team', current_user_role: role } as unknown as GroupDetails, onBack,
    undoText: { undo: 'Undo', countdown: 'Undo, {seconds} seconds left' },
  }));
  return { result, setGroupConfirm, onBack, setModal, applyGroupDetails, refreshGroupDetails };
};

const lastConfirm = (setGroupConfirm: ReturnType<typeof vi.fn>) => setGroupConfirm.mock.lastCall?.[0] as GroupProfileConfirmState;

describe('useGroupManagement leave', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    authFetch.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
  });
  afterEach(() => vi.useRealTimers());

  it('asks with the group name and plain points, then leaves with POST', async () => {
    const { result, setGroupConfirm, onBack } = setup('member');
    result.current.handleLeaveGroup();
    vi.runAllTimers();
    const confirm = lastConfirm(setGroupConfirm);
    expect(confirm).toMatchObject({ title: 'Leave Team?', kind: 'leave', isDestructive: true, confirmText: 'Leave group' });
    expect(confirm.consequences).toEqual(en.leaveGroupPoints);
    await confirm.onConfirm();
    expect(authFetch).toHaveBeenCalledWith(expect.stringMatching(/\/groups\/31\/leave$/), expect.objectContaining({ method: 'POST' }));
    expect(onBack).toHaveBeenCalled();
  });

  it('tells the owner to transfer ownership first', () => {
    const { result, setGroupConfirm } = setup('owner');
    result.current.handleLeaveGroup();
    vi.runAllTimers();
    expect(lastConfirm(setGroupConfirm)).toMatchObject({ isError: true, message: en.ownerLeaveGroupHint });
    expect(authFetch).not.toHaveBeenCalled();
  });
});

describe('useGroupManagement delete', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    undoToast.mockReset();
    authFetch.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
  });
  afterEach(() => vi.useRealTimers());

  const confirmDelete = () => {
    const { result, setGroupConfirm, onBack } = setup('owner');
    result.current.handleDeleteGroup();
    vi.runAllTimers();
    void lastConfirm(setGroupConfirm).onConfirm();
    return { onBack, options: undoToast.mock.lastCall?.[0] as { message: string; onUndo: () => void; onExpire: () => void } };
  };

  it('leaves the group screen and waits for the undo countdown before deleting', async () => {
    const { onBack, options } = confirmDelete();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(options.message).toBe(en.groupDeleted);
    expect(authFetch).not.toHaveBeenCalled();
    options.onExpire();
    await vi.waitFor(() => expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('/groups/delete/31'), expect.objectContaining({ method: 'DELETE' })));
  });

  it('never deletes when the user presses Undo', () => {
    const { options } = confirmDelete();
    options.onUndo();
    vi.runAllTimers();
    expect(authFetch).not.toHaveBeenCalled();
  });
});

describe('useGroupManagement add participant', () => {
  beforeEach(() => authFetch.mockReset());

  it.each([
    [{}, 'This group is full (10,000 members)'],
    [{ encrypted_since: '2026-12-01T00:00:00Z' }, 'Encrypted groups have up to 500 members'],
    [{ encrypted_since: '2026-12-01T00:00:00Z', encrypted_until: '2026-12-02T00:00:00Z' }, 'This group is full (10,000 members)'],
  ])('says the group is full when the server answers limit_reached (%o)', async (encryption, message) => {
    authFetch.mockResolvedValue(new Response(JSON.stringify({ code: 'limit_reached', status: 409 }), { status: 409, headers: { 'Content-Type': 'application/problem+json' } }));
    const setModal = vi.fn();
    const applyGroupDetails = vi.fn();
    const { result } = renderHook(() => useGroupManagement({
      chatId: '31', token: 't', groupForm: { name: 'News', description: '' }, setModal,
      translations: en as unknown as GroupTranslations, setIsSavingGroup: vi.fn(), applyGroupDetails,
      participantInput: 'zed', setParticipantInput: vi.fn(), refreshGroupDetails: vi.fn(), setGroupConfirm: vi.fn(),
      groupDetails: { name: 'News', current_user_role: 'owner', ...encryption } as unknown as GroupDetails, onBack: vi.fn(),
      undoText: { undo: 'Undo', countdown: 'Undo, {seconds} seconds left' },
    }));
    await result.current.handleAddParticipant();
    expect(setModal).toHaveBeenCalledWith({ type: 'error', message });
    expect(applyGroupDetails).not.toHaveBeenCalled();
  });
});

describe('useGroupManagement remove participant', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    authFetch.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
  });
  afterEach(() => vi.useRealTimers());

  it('reloads the group after the empty 204 instead of reading it as group details', async () => {
    const { result, setGroupConfirm, setModal, applyGroupDetails, refreshGroupDetails } = setup('owner');
    void result.current.handleRemoveParticipant('ben');
    vi.runAllTimers();
    await lastConfirm(setGroupConfirm).onConfirm();
    expect(authFetch).toHaveBeenCalledWith(expect.stringContaining('/groups/31/participants/ben'), expect.objectContaining({ method: 'DELETE' }));
    expect(refreshGroupDetails).toHaveBeenCalledOnce();
    expect(applyGroupDetails).not.toHaveBeenCalled();
    expect(setModal).not.toHaveBeenCalled();
  });
});
