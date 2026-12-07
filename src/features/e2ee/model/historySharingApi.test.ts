import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/shared/api/generated/schema';

const h = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), upload: vi.fn(), fetch: vi.fn() }));

vi.mock('@/shared/api/client', () => ({ apiClient: { GET: h.get, POST: h.post } }));
vi.mock('@/shared/api/encryptedUpload', () => ({ uploadCiphertext: h.upload }));
vi.mock('@/shared/auth/session', () => ({ authFetch: h.fetch }));
vi.mock('@/shared/lib/resolveMediaUrl', () => ({ resolveMediaUrl: (path: string) => `https://chat.test${path}` }));

const reply = (status: number, data?: unknown) => ({ data, error: status >= 400 ? {} : undefined, response: new Response(null, { status }) });

const member = (id: string, role: components['schemas']['GroupRole']) => ({ user: { id }, role, joined_at: '2026-12-01T00:00:00Z' });

const load = () => import('./historySharingApi');

describe('history sharing server calls', () => {
  beforeEach(() => {
    h.get.mockReset();
    h.post.mockReset();
    h.upload.mockReset();
    h.fetch.mockReset();
  });

  it('reads group facts with the owner and admins as the ones who answer history requests', async () => {
    const { historySharingApi } = await load();
    h.get.mockResolvedValue(reply(200, {
      owner_id: '1', encrypted: true, history_for_link_joins: true, my_history_pending: false,
      members: [member('1', 'owner'), member('2', 'admin'), member('3', 'moderator'), member('4', 'member')],
    }));

    await expect(historySharingApi.group('77')).resolves.toEqual({
      encrypted: true, historyForLinkJoins: true, memberIds: ['1', '2', '3', '4'], managerIds: ['1', '2'], myHistoryPending: false,
    });
    h.get.mockResolvedValue(reply(404));
    await expect(historySharingApi.group('77')).resolves.toBeNull();
  });

  it('lists only groups that are encrypted now, across pages', async () => {
    const { historySharingApi } = await load();
    h.get
      .mockResolvedValueOnce(reply(200, { items: [
        { id: '1', type: 'group', encrypted_since: '2026-12-01T00:00:00Z' },
        { id: '2', type: 'direct', encrypted_since: '2026-12-01T00:00:00Z' },
      ], next_cursor: 'c1' }))
      .mockResolvedValueOnce(reply(200, { items: [
        { id: '3', type: 'group', encrypted_since: '2026-12-01T00:00:00Z', encrypted_until: '2026-12-02T00:00:00Z' },
        { id: '4', type: 'group', encrypted_since: null },
      ], next_cursor: null }));

    await expect(historySharingApi.encryptedGroups()).resolves.toEqual(['1']);
    expect(h.get.mock.calls[1][1]).toMatchObject({ params: { query: { after: 'c1', folder: 'all' } } });
  });

  it('turns added and joined lines with invited_by into join lines, marks link joins and skips public joins', async () => {
    const { historySharingApi } = await load();
    const line = (id: string, systemEvent: object) => ({ id, chat_id: '77', created_at: '2026-12-06T10:00:00Z', system_event: systemEvent });
    h.get.mockResolvedValue(reply(200, { items: [
      line('1', { kind: 'member_added', actor_id: '1', target_id: '5', invited_by: '1' }),
      line('2', { kind: 'member_joined', actor_id: '6', invited_by: '2' }),
      line('3', { kind: 'member_joined', actor_id: '7' }),
      line('6', { kind: 'member_joined', actor_id: '8', invited_by: '2', joined_by_link: true }),
      line('4', { kind: 'group_renamed', actor_id: '1' }),
      { id: '5', chat_id: '77', created_at: '2026-12-06T10:00:00Z', system_event: null },
    ], next_cursor: null }));

    const lines = await historySharingApi.joinLines('77', 0);

    expect(lines.map(({ messageId, kind, byLink, memberId, invitedBy }) => ({ messageId, kind, byLink, memberId, invitedBy }))).toEqual([
      { messageId: '1', kind: 'member_added', byLink: false, memberId: '5', invitedBy: '1' },
      { messageId: '2', kind: 'member_joined', byLink: false, memberId: '6', invitedBy: '2' },
      { messageId: '6', kind: 'member_joined', byLink: true, memberId: '8', invitedBy: '2' },
    ]);
  });

  it('reads back page by page through the last week, so a join behind 100 newer messages still gets its bundle (L130)', async () => {
    const { historySharingApi } = await load();
    const text = (id: string, at: string) => ({ id, chat_id: '77', created_at: at, system_event: null });
    const join = (id: string, at: string) => ({ ...text(id, at), system_event: { kind: 'member_added', actor_id: '1', target_id: id, invited_by: '1' } });
    h.get
      .mockResolvedValueOnce(reply(200, { items: [text('300', '2026-12-06T10:00:00Z'), join('301', '2026-12-06T11:00:00Z')], next_cursor: '300' }))
      .mockResolvedValueOnce(reply(200, { items: [join('200', '2026-12-03T10:00:00Z'), text('201', '2026-12-04T10:00:00Z')], next_cursor: '200' }))
      .mockResolvedValueOnce(reply(200, { items: [join('100', '2026-11-20T10:00:00Z'), text('101', '2026-11-29T10:00:00Z')], next_cursor: '100' }));

    const lines = await historySharingApi.joinLines('77', Date.parse('2026-11-30T00:00:00Z'));

    expect(lines.map((line) => line.messageId)).toEqual(['100', '200', '301']);
    expect(h.get).toHaveBeenCalledTimes(3);
    expect(h.get.mock.calls.map(([, options]) => options.params.query.before)).toEqual([undefined, '300', '200']);
  });

  it('stops reading back after twenty pages', async () => {
    const { historySharingApi } = await load();
    h.get.mockImplementation(async () => reply(200, { items: [{ id: '1', chat_id: '77', created_at: '2026-12-06T10:00:00Z', system_event: null }], next_cursor: '1' }));

    await historySharingApi.joinLines('77', 0);

    expect(h.get).toHaveBeenCalledTimes(20);
  });

  it('treats 409 on a finished history request as someone else being faster, and other failures as errors', async () => {
    const { historySharingApi } = await load();
    h.post.mockResolvedValueOnce(reply(204)).mockResolvedValueOnce(reply(409)).mockResolvedValueOnce(reply(500));

    await expect(historySharingApi.requestDone('77', '5')).resolves.toBeUndefined();
    await expect(historySharingApi.requestDone('77', '5')).resolves.toBeUndefined();
    await expect(historySharingApi.requestDone('77', '5')).rejects.toMatchObject({ status: 500 });
    expect(h.post).toHaveBeenCalledWith('/groups/{chat_id}/history-requests/{user_id}/done', { params: { path: { chat_id: '77', user_id: '5' } } });
  });

  it('uploads a bundle as a key bundle for one member and downloads it without the media cache', async () => {
    const { historySharingApi } = await load();
    h.upload.mockResolvedValue({ url: '/api/v2/attachments/9/content' });
    h.fetch.mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]))).mockResolvedValueOnce(new Response(null, { status: 403 }));
    const onProgress = vi.fn();

    await expect(historySharingApi.upload(new Uint8Array([1, 2, 3]), { chatId: '77', recipientId: '5', onProgress })).resolves.toBe('/api/v2/attachments/9/content');
    expect(h.upload).toHaveBeenCalledWith(expect.any(Blob), { kind: 'file', bundle: { chatId: '77', recipientId: '5' }, onProgress });
    await expect(historySharingApi.download('/api/v2/attachments/9/content')).resolves.toEqual(new Uint8Array([1, 2, 3]));
    expect(h.fetch).toHaveBeenCalledWith('https://chat.test/api/v2/attachments/9/content', { cache: 'no-store' });
    await expect(historySharingApi.download('/api/v2/attachments/9/content')).rejects.toMatchObject({ status: 403 });
  });
});
