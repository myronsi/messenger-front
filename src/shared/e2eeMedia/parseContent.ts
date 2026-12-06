import { isDrawing } from '@/shared/ui/drawing/model';
import type { EncryptedFile } from './encryptedFile';
import {
  MAX_ALBUM, MAX_DIMENSION, MSGTYPE, THUMBNAIL_LIMIT, UPLOAD_LIMITS, WAVEFORM_BARS,
  type AlbumContent, type EncryptedMediaContent, type MediaContent, type MediaKind, type MediaMsgtype, type PartInfo,
} from './content';

export interface DeclaredAttachment {
  id: string;
  kind: MediaKind;
  part: 'thumbnail' | 'display' | null;
}

const MAX_CAPTION = 4096;
const MAX_TEXT = 255;
const KEY = /^[A-Za-z0-9_-]{43}$/;
const IV = /^[A-Za-z0-9+/]{21}[AQgw](?:==)?$/;
const HASH = /^[A-Za-z0-9+/]{43}=?$/;
const MEDIA_TYPES = new Set<MediaMsgtype>(['m.image', 'm.video', 'm.audio', 'm.file']);

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown, max = MAX_TEXT): value is string => typeof value === 'string' && value.length <= max;
const isCount = (value: unknown, max: number, min = 0): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const optional = (value: unknown, check: (value: unknown) => boolean) => value === undefined || check(value);

class Files {
  private used = new Set<string>();
  constructor(private byId: Map<string, DeclaredAttachment>) {}

  take(value: unknown, part: DeclaredAttachment['part']): value is EncryptedFile {
    if (!isObject(value) || value.v !== 'v2' || typeof value.url !== 'string' || this.used.has(value.url)) return false;
    const declared = this.byId.get(value.url);
    if (!declared || declared.part !== part) return false;
    const { key, iv, hashes } = value;
    if (!isObject(key) || key.kty !== 'oct' || key.alg !== 'A256CTR' || key.ext !== true || !isText(key.k) || !KEY.test(key.k)) return false;
    if (!Array.isArray(key.key_ops) || !key.key_ops.includes('decrypt')) return false;
    if (!isText(iv) || !IV.test(iv) || !isObject(hashes) || !isText(hashes.sha256) || !HASH.test(hashes.sha256)) return false;
    this.used.add(value.url);
    return true;
  }

  kindOf(url: string) {
    return this.byId.get(url)?.kind;
  }

  allUsed(count: number) {
    return this.used.size === count;
  }
}

const isPartInfo = (value: unknown): value is PartInfo => isObject(value) && isText(value.mimetype)
  && isCount(value.size, THUMBNAIL_LIMIT) && optional(value.w, (w) => isCount(w, MAX_DIMENSION, 1)) && optional(value.h, (h) => isCount(h, MAX_DIMENSION, 1));

const isWaveform = (value: unknown) => Array.isArray(value) && value.length <= WAVEFORM_BARS && value.every((bar) => isCount(bar, 255));

const isInfo = (info: unknown, limit: number, files: Files) => {
  if (!isObject(info) || !isText(info.mimetype) || !isCount(info.size, limit)) return false;
  if (!optional(info.w, (w) => isCount(w, MAX_DIMENSION, 1)) || !optional(info.h, (h) => isCount(h, MAX_DIMENSION, 1))) return false;
  if (!optional(info.duration, (duration) => isCount(duration, Number.MAX_SAFE_INTEGER))) return false;
  if (!optional(info['io.messenger.filename'], (name) => isText(name)) || !optional(info['io.messenger.thumbhash'], (hash) => isText(hash, 64))) return false;
  if (!optional(info['io.messenger.waveform'], isWaveform) || !optional(info['io.messenger.drawing'], isDrawing)) return false;
  if ((info.thumbnail_file === undefined) !== (info.thumbnail_info === undefined)) return false;
  if (info.thumbnail_file !== undefined && !(files.take(info.thumbnail_file, 'thumbnail') && isPartInfo(info.thumbnail_info))) return false;
  const display = info['io.messenger.display_file'];
  if ((display === undefined) !== (info['io.messenger.display_info'] === undefined)) return false;
  return display === undefined || (files.take(display, 'display') && isObject(info['io.messenger.display_info']));
};

const isMedia = (value: unknown, files: Files): value is MediaContent => {
  if (!isObject(value) || !MEDIA_TYPES.has(value.msgtype as MediaMsgtype) || !isText(value.body, MAX_CAPTION)) return false;
  if (!optional(value['io.messenger.voice'], (voice) => voice === true)) return false;
  if (!files.take(value.file, null)) return false;
  const kind = files.kindOf((value.file as EncryptedFile).url) ?? 'file';
  return isInfo(value.info, UPLOAD_LIMITS[kind], files);
};

const isAlbum = (value: Json, files: Files): value is Json & AlbumContent => isText(value.body, MAX_CAPTION)
  && Array.isArray(value.items) && value.items.length >= 1 && value.items.length <= MAX_ALBUM
  && value.items.every((item) => isMedia(item, files) && (item.msgtype === 'm.image' || item.msgtype === 'm.video'));

export const parseMediaContent = (value: unknown, attachments: DeclaredAttachment[]): EncryptedMediaContent | null => {
  if (!isObject(value)) return null;
  const files = new Files(new Map(attachments.map((attachment) => [attachment.id, attachment])));
  const valid = value.msgtype === 'io.messenger.album' ? isAlbum(value, files) : isMedia(value, files);
  return valid && files.allUsed(attachments.length) ? value as unknown as EncryptedMediaContent : null;
};

export const declaredMatches = (item: MediaContent, declared: MediaKind | undefined) => {
  if (!declared) return false;
  if (declared === 'voice') return item.msgtype === 'm.audio' && item['io.messenger.voice'] === true;
  return MSGTYPE[declared] === item.msgtype && !item['io.messenger.voice'];
};

const OCTET = 'application/octet-stream';

export const shownAsFile = (item: MediaContent, declared: MediaKind | undefined): MediaContent => {
  if (declaredMatches(item, declared)) return item;
  const info = { mimetype: OCTET, size: item.info.size, 'io.messenger.filename': item.info['io.messenger.filename'] };
  return { msgtype: 'm.file', body: item.body, file: item.file, info };
};

export const mediaItems = (content: EncryptedMediaContent): MediaContent[] => (content.msgtype === 'io.messenger.album' ? content.items : [content]);
