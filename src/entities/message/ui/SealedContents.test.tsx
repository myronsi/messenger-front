import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/shared/lang/en';
import { setLinkPreviewsEnabled } from '@/shared/lib/linkPreviewSetting';
import { previewTiles, PREVIEW_ZOOM } from '../model/mapTiles';
import { contactContent, locationContent, sealedLabel, sealedLocation, sealedSticker, stickerContent } from '../model/sealedContent';
import { LocationMessage } from './LocationMessage';
import { SealedContact } from './SealedContact';
import LinkPreviewCard from './LinkPreviewCard';

const get = vi.hoisted(() => vi.fn());
const acquire = vi.hoisted(() => vi.fn((url: string) => ({ promise: Promise.resolve(`blob:${url}`), release: vi.fn() })));
const query = vi.hoisted(() => vi.fn(() => ({ currentData: undefined })));
vi.mock('@/shared/api/client', () => ({ apiClient: { GET: get } }));
vi.mock('@/shared/api/mediaCache', () => ({ acquireMedia: acquire }));
vi.mock('@/shared/api/config', () => ({ getApiBaseUrl: () => 'https://api.example/api/v2' }));
vi.mock('@/shared/api/goSocket', () => ({ isGoApi: () => true }));
vi.mock('../api/linkPreviewApi', () => ({ useGetLinkPreviewQuery: query }));
vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ translations: en, language: 'en' }) }));
vi.mock('@/shared/auth/session', async (original) => ({ ...(await original<object>()), useAccessToken: () => null }));
vi.mock('@/shared/ui/AuthenticatedImage', () => ({ AuthenticatedImage: ({ src }: { src?: string }) => <img alt="" data-testid="static-map" data-src={src} /> }));

describe('contents that travel only inside the envelope', () => {
  afterEach(() => {
    get.mockReset();
    acquire.mockClear();
    setLinkPreviewsEnabled(true);
  });

  it('builds the location envelope and reads it back, and labels each kind for previews', () => {
    const content = locationContent({ latitude: 48.137154, longitude: 11.576124, accuracy_m: 25, title: 'Marienplatz' });

    expect(content).toEqual({
      msgtype: 'm.location', body: '📍 Marienplatz', geo_uri: 'geo:48.137154,11.576124;u=25', lat: 48.137154, lon: 11.576124, accuracy_m: 25, title: 'Marienplatz',
    });
    expect(sealedLocation(content)).toEqual({ latitude: 48.137154, longitude: 11.576124, accuracy_m: 25, title: 'Marienplatz', map: null });
    expect(sealedLocation({ ...content, lat: 91 })).toBeNull();
    expect(sealedLabel(content, content.body, en)).toBe('📍 Marienplatz');
    expect(sealedLabel(contactContent('42'), '👤', en)).toBe(`👤 ${en.contactShare.label}`);
    expect(sealedLabel(stickerContent({ id: '9', pack_id: '3', pack_slug: 'Pack0001', emoji: '🐱' }), '🐱', en)).toBe(`🐱 ${en.sticker}`);
  });

  it('reads a sealed sticker only with a numeric sticker id, and drops a pack id or slug that is not well formed', () => {
    expect(sealedSticker(stickerContent({ id: '9', pack_id: '3', pack_slug: 'Pack0001', emoji: '🐱' })))
      .toEqual({ stickerId: '9', packId: '3', packSlug: 'Pack0001', emoji: '🐱' });
    expect(sealedSticker({ msgtype: 'io.messenger.sticker', body: '🐱', sticker_id: '9', pack_id: '../3', pack_slug: 'a/b' }))
      .toEqual({ stickerId: '9', packId: null, packSlug: null, emoji: '🐱' });
    expect(sealedSticker({ msgtype: 'io.messenger.sticker', body: '🐱', sticker_id: '9x' })).toBeNull();
    expect(sealedSticker({ msgtype: 'm.text', body: '🐱', sticker_id: '9' })).toBeNull();
  });

  it('draws the 640 × 320 preview from zoom-16 tiles without a chat id, never from /maps/static', async () => {
    const tiles = previewTiles(48.137154, 11.576124);

    expect(tiles.length).toBeGreaterThanOrEqual(6);
    expect(tiles.length).toBeLessThanOrEqual(12);
    for (const tile of tiles) expect(tile.url).toMatch(new RegExp(`^https://api\\.example/api/v2/maps/tiles/${PREVIEW_ZOOM}/\\d+/\\d+$`));

    render(<LocationMessage location={sealedLocation(locationContent({ latitude: 48.137154, longitude: 11.576124, title: 'Marienplatz' }))!} isMine={false} drawn />);

    await waitFor(() => expect(screen.getByTestId('location-tiles').querySelectorAll('img')).toHaveLength(tiles.length));
    expect(screen.queryByTestId('static-map')).toBeNull();
    expect(acquire.mock.calls.map(([url]) => url)).toEqual(tiles.map((tile) => tile.url));
    expect(acquire.mock.calls.some(([url]) => url.includes('static') || url.includes('chat'))).toBe(false);
  });

  it('shows a contact as the recipient\'s own view of that user, and "unavailable" on 404', async () => {
    get.mockResolvedValueOnce({ data: { id: '42', username: 'ben', display_name: 'Ben', avatar_url: null, is_deleted: false }, response: new Response('{}') });

    const { unmount } = render(<SealedContact userId="42" isMine={false} />);

    await waitFor(() => expect(screen.getByTestId('contact-message')).toHaveTextContent('Ben'));
    expect(get).toHaveBeenCalledWith('/users/{user_id}', { params: { path: { user_id: '42' } } });
    unmount();

    get.mockResolvedValueOnce({ data: undefined, response: new Response('{}', { status: 404 }) });
    render(<SealedContact userId="43" isMine={false} />);
    await waitFor(() => expect(screen.getByTestId('contact-message')).toHaveTextContent(en.contactShare.unavailable));
  });

  it('asks for no link preview while link previews are off', () => {
    act(() => setLinkPreviewsEnabled(false));

    render(<LinkPreviewCard url="https://example.com/post" isMine={false} />);

    expect(query).toHaveBeenLastCalledWith('https://example.com/post', expect.objectContaining({ skip: true }));
    expect(localStorage.getItem('messenger.linkPreviews')).toBe('off');
  });
});
