import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLowDataMode } from '@/shared/lib/lowDataMode';
import ImageMessage from './ImageMessage';
import { MediaVisual } from './MediaVisual';

const requested = vi.hoisted(() => [] as string[]);

vi.mock('@/shared/contexts/LanguageContext', () => ({ useLanguage: () => ({ translations: {}, language: 'en' }) }));
vi.mock('@/shared/lib/thumbhash', () => ({ placeholderDataURL: () => undefined }));
vi.mock('./AnimationVideo', () => ({ AnimationVideo: () => <video data-testid="gif-animation" /> }));
vi.mock('@/shared/ui/AuthenticatedImage', async () => {
  const { forwardRef } = await import('react');
  type Props = React.ImgHTMLAttributes<HTMLImageElement> & { fallbackSrc?: string };
  return {
    AuthenticatedImage: forwardRef<HTMLImageElement, Props>(({ fallbackSrc, ...props }, ref) => {
      [props.src, fallbackSrc].forEach((url) => { if (url) requested.push(url); });
      return <img ref={ref} {...props} />;
    }),
  };
});

const plain = { fileUrl: '/api/v2/attachments/a1/content', thumbnailUrl: '/thumb.webp', displayUrl: '/display.webp' };
const encrypted = { fileUrl: 'e2ee-media:original', thumbnailUrl: 'e2ee-media:thumbnail', displayUrl: 'e2ee-media:display' };

afterEach(() => {
  cleanup();
  setLowDataMode(false);
  requested.length = 0;
});

describe('photo bubbles', () => {
  it.each([['plain', plain], ['encrypted', encrypted]])('loads the original after a failed thumbnail only when low-data mode is off (%s)', (_, urls) => {
    render(<ImageMessage {...urls} fileName="beach.jpg" isMine={false} />);
    fireEvent.error(screen.getByAltText('beach.jpg'));
    expect(screen.getByAltText('beach.jpg')).toHaveAttribute('src', urls.fileUrl);
  });

  it.each([['plain', plain], ['encrypted', encrypted]])('never fetches the original in low-data mode (%s)', (_, urls) => {
    setLowDataMode(true);
    const onBroken = vi.fn();
    render(<ImageMessage {...urls} fileName="beach.jpg" isMine={false} onBroken={onBroken} />);
    expect(screen.getByAltText('beach.jpg')).toHaveAttribute('src', urls.thumbnailUrl);
    fireEvent.error(screen.getByAltText('beach.jpg'));
    expect(screen.getByAltText('beach.jpg')).toHaveAttribute('src', urls.displayUrl);
    fireEvent.error(screen.getByAltText('beach.jpg'));
    expect(onBroken).toHaveBeenCalledOnce();
    expect(requested).not.toContain(urls.fileUrl);
  });

  it('shows a placeholder to tap instead of the original when a photo has no thumbnail and no smaller copy', () => {
    setLowDataMode(true);
    render(<ImageMessage fileUrl={plain.fileUrl} fileName="small.png" isMine={false} width={400} height={300} />);
    expect(screen.getByTestId('image-held')).toHaveAccessibleName('small.png');
    expect(screen.queryByAltText('small.png')).not.toBeInTheDocument();
    expect(requested).toEqual([]);
  });

  it('still shows the own photo that is being sent', () => {
    setLowDataMode(true);
    render(<ImageMessage fileUrl="blob:local" fileName="mine.png" isMine />);
    expect(screen.getByAltText('mine.png')).toHaveAttribute('src', 'blob:local');
  });

  it('plays a GIF only when low-data mode is off, and switches at once', () => {
    render(<ImageMessage {...plain} animationUrl="/gif.mp4" fileName="cat.gif" isMine={false} />);
    fireEvent.load(screen.getByAltText('cat.gif'));
    expect(screen.getByTestId('gif-animation')).toBeInTheDocument();
    act(() => setLowDataMode(true));
    expect(screen.queryByTestId('gif-animation')).not.toBeInTheDocument();
  });
});

describe('album tiles', () => {
  it('falls back to the original behind the thumbnail only when low-data mode is off', () => {
    const { rerender } = render(<MediaVisual url="/original.jpg" poster="/thumb.webp" isVideo={false} />);
    expect(requested).toEqual(expect.arrayContaining(['/thumb.webp', '/original.jpg']));
    requested.length = 0;
    act(() => setLowDataMode(true));
    rerender(<MediaVisual url="/original.jpg" poster="/thumb.webp" isVideo={false} />);
    expect(requested).toContain('/thumb.webp');
    expect(requested).not.toContain('/original.jpg');
  });

  it('shows a placeholder for a tile without a thumbnail in low-data mode and reports it ready', () => {
    setLowDataMode(true);
    const onReady = vi.fn();
    render(<MediaVisual url="/original.jpg" isVideo={false} onReady={onReady} />);
    expect(screen.getByTestId('media-held')).toBeInTheDocument();
    expect(onReady).toHaveBeenCalled();
    expect(requested).toEqual([]);
  });

  it('shows only the poster of a video in both modes', () => {
    render(<MediaVisual url="/clip.mp4" poster="/poster.webp" isVideo />);
    act(() => setLowDataMode(true));
    render(<MediaVisual url="/clip.mp4" poster="/poster.webp" isVideo />);
    expect(requested).toContain('/poster.webp');
    expect(requested).not.toContain('/clip.mp4');
  });
});
