import { describe, expect, it, vi } from 'vitest';
import { forgetGroupMemberIds, groupMemberIds } from './memberIds';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ apiClient: { GET: get } }));

const answer = (status: number, ids: string[] | null, etag?: string) => ({
  data: ids ? { user_ids: ids } : undefined,
  response: new Response(status === 304 ? null : '{}', { status, headers: etag ? { ETag: etag } : {} }),
});

describe('member ids of an encrypted group', () => {
  it('sends the last ETag before every send and keeps the list on 304', async () => {
    get.mockResolvedValueOnce(answer(200, ['1', '2', '3'], '"v1"')).mockResolvedValueOnce(answer(304, null));

    await expect(groupMemberIds('70')).resolves.toEqual(['1', '2', '3']);
    await expect(groupMemberIds('70')).resolves.toEqual(['1', '2', '3']);

    expect(get.mock.calls[0][1]).toMatchObject({ params: { path: { chat_id: '70' } }, headers: undefined });
    expect(get.mock.calls[1][1]).toMatchObject({ headers: { 'If-None-Match': '"v1"' } });
  });

  it('takes the new list when the members changed, and asks without ETag after a membership event', async () => {
    get.mockReset();
    get.mockResolvedValueOnce(answer(200, ['1', '2', '3'], '"v1"'))
      .mockResolvedValueOnce(answer(200, ['1', '2'], '"v2"'))
      .mockResolvedValueOnce(answer(200, ['1', '2', '4'], '"v3"'));

    await groupMemberIds('71');
    await expect(groupMemberIds('71')).resolves.toEqual(['1', '2']);
    forgetGroupMemberIds('71');
    await expect(groupMemberIds('71')).resolves.toEqual(['1', '2', '4']);

    expect(get.mock.calls[1][1]).toMatchObject({ headers: { 'If-None-Match': '"v1"' } });
    expect(get.mock.calls[2][1]).toMatchObject({ headers: undefined });
  });

  it('fails the send when the server refuses the list', async () => {
    get.mockReset();
    get.mockResolvedValueOnce({ error: { status: 409, code: 'conflict' }, response: new Response('{}', { status: 409 }) });

    await expect(groupMemberIds('72')).rejects.toBeDefined();
  });
});
