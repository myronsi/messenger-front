import { useEffect, useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';
import { acquireMedia } from '@/shared/api/mediaCache';
import { PREVIEW_HEIGHT, PREVIEW_WIDTH, TILE_SIZE, previewTiles, type PreviewTile } from '../model/mapTiles';

const percent = (value: number, of: number) => `${(value / of) * 100}%`;

const Tile = ({ tile }: { tile: PreviewTile }) => {
  const [source, setSource] = useState<string | null>(null);
  useEffect(() => {
    const lease = acquireMedia(tile.url);
    let live = true;
    lease.promise.then((url) => { if (live) setSource(url); }, () => undefined);
    return () => {
      live = false;
      lease.release();
    };
  }, [tile.url]);
  if (!source) return null;
  return (
    <img src={source} alt="" draggable={false} className="absolute max-w-none"
      style={{
        left: percent(tile.left, PREVIEW_WIDTH), top: percent(tile.top, PREVIEW_HEIGHT),
        width: percent(TILE_SIZE, PREVIEW_WIDTH), height: percent(TILE_SIZE, PREVIEW_HEIGHT),
      }} />
  );
};

export const LocationTiles = ({ latitude, longitude }: { latitude: number; longitude: number }) => {
  const tiles = useMemo(() => previewTiles(latitude, longitude), [latitude, longitude]);
  return (
    <span data-testid="location-tiles" className="absolute inset-0 block">
      {tiles.map((tile) => <Tile key={tile.url} tile={tile} />)}
      <MapPin aria-hidden="true" className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-full fill-primary text-background" />
    </span>
  );
};
