import { describe, expect, it, vi } from 'vitest';
import { withGoTransport } from './goTransport';
import { goClientEvent, goServerEvent } from './goSocket';
import { compareIds } from './entityId';

const base = 'https://staging.example.test/api/v2';
const id = '9007199254740993';
const user = { id, username: 'alice', display_name: 'Alice', contact_name: 'My Alice', avatar_url: null, bio: null, is_online: false, last_seen: null, is_deleted: false };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('Go migration transport', () => {
  it('reads exception lists of every privacy setting and keeps the direct message values', async () => {
    const privacy = {
      avatar_visibility: 'contacts', direct_messages: 'shared_chats', search_visibility: 'everyone', profile_visibility: 'everyone',
      presence_visibility: 'everyone', group_invites: 'everyone', read_receipts_enabled: true,
      exceptions: { direct_messages: { allow: [id], deny: [] }, search_visibility: { allow: [], deny: [id] } },
    };
    const native = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => (String(input).endsWith(`/users/${id}`) ? json(user) : json(privacy)));
    const result = await (await withGoTransport(native as typeof fetch, base)(`${base}/me/privacy`)).json();
    expect(result.avatar_visibility).toBe('shared_chats');
    expect(result.direct_messages).toBe('shared_chats');
    expect(result.privacy_exceptions.direct_messages.allow[0].username).toBe('alice');
    expect(result.privacy_exceptions.search_visibility.deny[0].username).toBe('alice');

    native.mockClear();
    await withGoTransport(native as typeof fetch, base)(`${base}/me/privacy`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ direct_messages: 'shared_chats', avatar_visibility: 'shared_chats' }),
    });
    expect(JSON.parse(String(native.mock.calls[0][1]?.body))).toEqual({ direct_messages: 'contacts', avatar_visibility: 'contacts' });
  });

  it('does not send an empty read receipt', async () => {
    const native = vi.fn();
    const response = await withGoTransport(native, base)(`${base}/chats/1/read`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message_ids: [] }) });
    expect(native).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({ read_message_ids: [] });
  });

  it('selects the largest read ID without losing Snowflake precision', async () => {
    const native = vi.fn().mockResolvedValue(json({}));
    await withGoTransport(native, base)(`${base}/chats/1/read`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message_ids: ['9007199254740992', id, '9'] }) });
    expect(JSON.parse(native.mock.calls[0][1].body)).toEqual({ message_id: id });
  });
  it('preserves Request bodies when passing through Python and unrelated endpoints', async () => {
    for (const [configuredBase, target] of [['https://legacy.example.test', 'https://legacy.example.test/auth/login'], [base, 'https://other.example.test/upload']]) {
      const native = vi.fn(async (input: RequestInfo | URL) => {
        expect(await (input as Request).json()).toEqual({ username: 'alice', password: 'test-password' });
        return json({ ok: true });
      });
      const request = new Request(target, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'alice', password: 'test-password' }) });
      const response = await withGoTransport(native as typeof fetch, configuredBase)(request);
      expect(response.ok).toBe(true);
      expect(native).toHaveBeenCalledOnce();
    }
  });
  it('keeps IDs exact in links, sorting, and outgoing WebSocket frames', () => {
    expect(compareIds(id, '9007199254740992')).toBe(1);
    expect(compareIds('10', '9')).toBe(1);
    expect(goClientEvent({ type: 'message', content: 'hello {world}', client_temp_id: -1 }, id)).toEqual({
      type: 'message', chat_id: id, client_temp_id: '-1', data: { type: 'text', content: 'hello {world}', reply_to: null },
    });
  });

  it('reads a 204 to the end and passes it on as an empty 204, so DevTools shows no aborted request', async () => {
    const drain = vi.fn().mockResolvedValue(new ArrayBuffer(0));
    const native = vi.fn().mockResolvedValue({ ok: true, status: 204, statusText: 'No Content', headers: new Headers({ 'X-Request-Id': 'r1' }), arrayBuffer: drain });
    const response = await withGoTransport(native, base)(`${base}/me/notifications`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true }),
    });
    expect(drain).toHaveBeenCalledOnce();
    expect(response.status).toBe(204);
    expect(response.headers.get('X-Request-Id')).toBe('r1');
    expect(await response.text()).toBe('');
  });
  it('maps chat and group deletion to their Go resources', async () => {
    const native = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const fetch = withGoTransport(native, base);
    await fetch(`${base}/chats/delete/${id}`, { method: 'DELETE' });
    await fetch(`${base}/groups/delete/${id}`, { method: 'DELETE' });
    expect(native.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
      [`${base}/chats/${id}`, 'DELETE'],
      [`${base}/groups/${id}`, 'DELETE'],
    ]);
  });
  it('reports a successful forward in the shape the forward dialog reads', async () => {
    const native = vi.fn().mockResolvedValue(json({ items: [{ id: '77', chat_id: id }, { id: '78', chat_id: '5' }] }, 201));
    const response = await withGoTransport(native, base)(`${base}/messages/forward`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source_message_id: '9', target_chat_ids: [id, '5'] }),
    });
    expect(native.mock.calls[0][0]).toBe(`${base}/messages/9/forward`);
    expect(JSON.parse(native.mock.calls[0][1].body)).toEqual({ chat_ids: [id, '5'] });
    expect(await response.json()).toEqual({
      forwarded: [{ chat_id: id, message_id: '77' }, { chat_id: '5', message_id: '78' }], failed: [],
    });
  });
  it('maps self-profile edits to PATCH /me without dropping authentication', async () => {
    const native = vi.fn().mockResolvedValue(json(user));
    const fetch = withGoTransport(native, base);
    const response = await fetch(`${base}/auth/me`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test' }, body: JSON.stringify({ display_name: 'Alice' }) });
    const [url, init] = native.mock.calls[0];
    expect(url).toBe(`${base}/me`);
    expect(init.method).toBe('PATCH');
    expect(init.headers.get('Authorization')).toBe('Bearer test');
    expect(await response.json()).toMatchObject({ id, display_name: 'My Alice', account_display_name: 'Alice' });
  });

  it('loads every chat page and retains string IDs in screen models', async () => {
    const chat = { id, type: 'direct', name: 'Alice', peer: user, avatar_url: null, is_pinned: false, unread_count: 2, last_message: null, created_at: '2026-01-01T00:00:00Z' };
    const native = vi.fn().mockResolvedValueOnce(json({ items: [chat], next_cursor: 'page2' })).mockResolvedValueOnce(json({ items: [], next_cursor: null }));
    const response = await withGoTransport(native, base)(`${base}/chats/list/bob`);
    expect(native.mock.calls[1][0]).toContain('after=page2');
    expect(await response.json()).toMatchObject({ chats: [{ id, interlocutor_name: 'alice', unread_count: 2 }] });
  });

  it('passes backend errors through and does not turn failed lookups into empty lists', async () => {
    const native = vi.fn().mockResolvedValue(json({ code: 'unauthenticated' }, 401));
    const response = await withGoTransport(native, base)(`${base}/chats/list/bob`);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ code: 'unauthenticated' });
  });

  it('isolates events from other chats on the global WebSocket stream', () => {
    expect(goServerEvent({ type: 'delete', event_id: '7', chat_id: '999', data: { message_id: id, scope: 'everyone' } }, id)).toBeNull();
    expect(goServerEvent({ type: 'delete', event_id: '7', chat_id: id, data: { message_id: id, scope: 'everyone' } }, id)).toEqual({ type: 'delete', message_id: id });
  });

  it('keeps the moderation marker and the reason of a removed message', () => {
    const removed = {
      type: 'delete', event_id: '8', chat_id: id,
      data: { message_id: id, scope: 'everyone', removed_by_moderation: true, moderation_reason: { code: 'spam', text: 'Ads' } },
    } as unknown as Parameters<typeof goServerEvent>[0];
    expect(goServerEvent(removed, id)).toEqual({
      type: 'delete', message_id: id, removed_by_moderation: true, moderation_reason: { code: 'spam', text: 'Ads' },
    });
  });

  it('does not truncate media after the first backend page', async () => {
    const message = { id, chat_id: '1', sender: user, content: '', attachment: null, type: 'text',
      reply_to: null, reactions: [], read_by: [], created_at: '2026-01-01T00:00:00Z', edited_at: null, is_deleted: false };
    const native = vi.fn().mockResolvedValueOnce(json({ items: [{ message }], next_cursor: 'next' }))
      .mockResolvedValueOnce(json({ items: [{ message: { ...message, id: '9007199254740994' } }], next_cursor: null }));
    const response = await withGoTransport(native, base)(`${base}/messages/photos/1`);
    expect(native.mock.calls[1][0]).toContain('after=next');
    expect((await response.json()).photos.map((photo: {id: string}) => photo.id)).toEqual([id, '9007199254740994']);
  });

  it('lists the files of a chat from the file media kind', async () => {
    const attachment = { id: 'a1', kind: 'file', url: '/media/a1', filename: 'route.zip', content_type: 'application/zip', size: 12 };
    const message = { id, chat_id: '1', sender: user, content: 'pack', attachment, type: 'file',
      reply_to: null, reactions: [], read_by: [], created_at: '2026-01-01T00:00:00Z', edited_at: null, is_deleted: false };
    const native = vi.fn().mockResolvedValue(json({ items: [{ message }], next_cursor: null }));
    const response = await withGoTransport(native, base)(`${base}/messages/files/1`);
    expect(native.mock.calls[0][0]).toContain('/chats/1/media?kind=file');
    expect((await response.json()).files).toEqual([expect.objectContaining({ id, file_name: 'route.zip', caption: 'pack', file_size: 12 })]);
  });

  it('keeps the envelope of an encrypted media item so the list can decrypt it', async () => {
    const encrypted = { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'c', session_id: 's', sender_key: 'k', device_id: 'D' };
    const attachments = [
      { id: 'a1', kind: 'voice', url: '/media/a1', filename: '', content_type: 'application/octet-stream', size: 40, part: null },
    ];
    const message = { id, chat_id: '1', sender: user, content: null, attachment: null, attachments, type: 'voice', encrypted,
      reply_to: null, reactions: [], read_by: [], created_at: '2026-01-01T00:00:00Z', edited_at: null, is_deleted: false };
    const native = vi.fn().mockResolvedValue(json({ items: [{ message }], next_cursor: null }));
    const response = await withGoTransport(native, base)(`${base}/messages/audios/1`);
    expect(native.mock.calls[0][0]).toContain('/chats/1/media?kind=audio');
    const [audio] = (await response.json()).audios;
    expect(audio.encrypted_message).toMatchObject({
      id, encrypted, chat_id: '1', sender_id: id, is_deleted: false,
      content: { album: [expect.objectContaining({ attachment_id: 'a1', kind: 'voice', file_url: '/media/a1' })] },
    });
  });

  it('keeps messages deleted for everyone as marked tombstones so replies can name them', async () => {
    const message = { id, chat_id: '1', sender: user, content: 'hi', attachment: null, type: 'text',
      reply_to: null, reactions: [], read_by: [], created_at: '2026-01-01T00:00:00Z', edited_at: null, is_deleted: false };
    const native = vi.fn().mockResolvedValue(json({ items: [message, { ...message, id: '9', content: null, is_deleted: true }], next_cursor: null }));
    const response = await withGoTransport(native, base)(`${base}/messages/history/1`);
    expect((await response.json()).history.map((item: { id: string; is_deleted: boolean }) => [item.id, item.is_deleted])).toEqual([[id, false], ['9', true]]);
  });

  it('passes a binary upload chunk through byte for byte with its content type', async () => {
    const chunk = new Uint8Array(3 * 1024 * 1024 + 7).map((_, index) => (index * 151 + 128) % 256);
    const native = vi.fn().mockResolvedValue(json({ id: 'u1', received: chunk.length }));
    await withGoTransport(native, base)(`${base}/upload-sessions/u1/chunks?offset=0`, {
      method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: new Blob([chunk]),
    });
    const [target, init] = native.mock.calls[0] as [string, RequestInit];
    const sent = new Uint8Array(await new Response(init.body).arrayBuffer());
    expect(target).toBe(`${base}/upload-sessions/u1/chunks?offset=0`);
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/octet-stream');
    expect(sent.length).toBe(chunk.length);
    expect(sent.every((byte, index) => byte === chunk[index])).toBe(true);
  });

  it('sends the current password when starting two-factor setup', async () => {
    const native = vi.fn().mockResolvedValue(json({ secret: 'test', otpauth_uri: 'otpauth://test' }));
    await withGoTransport(native, base)(`${base}/auth/me/2fa/setup`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-password' }),
    });
    expect(native.mock.calls[0][0]).toBe(`${base}/me/2fa/setup`);
    expect(JSON.parse(native.mock.calls[0][1].body)).toEqual({ password: 'test-password' });
  });
});
