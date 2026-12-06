import { getApiBaseUrl } from '@/shared/api/config';

export const TILE_SIZE = 256;
export const PREVIEW_ZOOM = 16;
export const PREVIEW_WIDTH = 640;
export const PREVIEW_HEIGHT = 320;

export interface PreviewTile {
  url: string;
  left: number;
  top: number;
}

const worldPixel = (latitude: number, longitude: number, zoom: number) => {
  const scale = TILE_SIZE * 2 ** zoom;
  const lat = Math.max(-85.05112878, Math.min(85.05112878, latitude)) * (Math.PI / 180);
  return {
    x: ((longitude + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * scale,
  };
};

export const tileUrl = (zoom: number, x: number, y: number) => `${String(getApiBaseUrl()).replace(/\/$/, '')}/maps/tiles/${zoom}/${x}/${y}`;

export const previewTiles = (latitude: number, longitude: number, zoom = PREVIEW_ZOOM): PreviewTile[] => {
  const center = worldPixel(latitude, longitude, zoom);
  const left = center.x - PREVIEW_WIDTH / 2;
  const top = center.y - PREVIEW_HEIGHT / 2;
  const count = 2 ** zoom;
  const tiles: PreviewTile[] = [];
  for (let ty = Math.floor(top / TILE_SIZE); ty <= Math.floor((top + PREVIEW_HEIGHT - 1) / TILE_SIZE); ty += 1) {
    if (ty < 0 || ty >= count) continue;
    for (let tx = Math.floor(left / TILE_SIZE); tx <= Math.floor((left + PREVIEW_WIDTH - 1) / TILE_SIZE); tx += 1) {
      tiles.push({ url: tileUrl(zoom, ((tx % count) + count) % count, ty), left: tx * TILE_SIZE - left, top: ty * TILE_SIZE - top });
    }
  }
  return tiles;
};
