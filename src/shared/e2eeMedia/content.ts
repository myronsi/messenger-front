import type { EncryptedFile } from './encryptedFile';

export type MediaKind = 'image' | 'video' | 'audio' | 'voice' | 'file';
export type MediaMsgtype = 'm.image' | 'm.video' | 'm.audio' | 'm.file';

const MIB = 1024 * 1024;
export const UPLOAD_LIMITS: Record<MediaKind, number> = { image: 20 * MIB, video: 100 * MIB, audio: 25 * MIB, voice: 25 * MIB, file: 100 * MIB };
export const THUMBNAIL_LIMIT = MIB;
export const MAX_DIMENSION = 16384;
export const MAX_ALBUM = 10;
export const WAVEFORM_BARS = 64;

export interface PartInfo {
  mimetype: string;
  size: number;
  w?: number;
  h?: number;
}

export interface MediaInfo {
  mimetype: string;
  size: number;
  w?: number;
  h?: number;
  duration?: number;
  thumbnail_file?: EncryptedFile;
  thumbnail_info?: PartInfo;
  'io.messenger.display_file'?: EncryptedFile;
  'io.messenger.display_info'?: PartInfo;
  'io.messenger.thumbhash'?: string;
  'io.messenger.waveform'?: number[];
  'io.messenger.drawing'?: unknown;
  'io.messenger.filename'?: string;
}

export interface MediaContent {
  msgtype: MediaMsgtype;
  body: string;
  file: EncryptedFile;
  info: MediaInfo;
  'io.messenger.voice'?: true;
}

export interface AlbumContent {
  msgtype: 'io.messenger.album';
  body: string;
  items: MediaContent[];
}

export type EncryptedMediaContent = MediaContent | AlbumContent;

export const MSGTYPE: Record<MediaKind, MediaMsgtype> = { image: 'm.image', video: 'm.video', audio: 'm.audio', voice: 'm.audio', file: 'm.file' };

export interface FileSource {
  file: EncryptedFile;
  name: string;
  mimetype: string;
  size: number;
}

export interface VisualSource extends FileSource {
  w: number;
  h: number;
  thumbnail?: { file: EncryptedFile; info: PartInfo };
  display?: { file: EncryptedFile; info: PartInfo };
  thumbhash?: string;
}

const media = (msgtype: MediaMsgtype, source: FileSource, caption: string, info: Partial<MediaInfo> = {}): MediaContent => ({
  msgtype,
  body: caption,
  file: source.file,
  info: { mimetype: source.mimetype, size: source.size, 'io.messenger.filename': source.name, ...info },
});

const visualInfo = (source: VisualSource): Partial<MediaInfo> => ({
  w: source.w,
  h: source.h,
  ...(source.thumbnail ? { thumbnail_file: source.thumbnail.file, thumbnail_info: source.thumbnail.info } : {}),
  ...(source.display ? { 'io.messenger.display_file': source.display.file, 'io.messenger.display_info': source.display.info } : {}),
  ...(source.thumbhash ? { 'io.messenger.thumbhash': source.thumbhash } : {}),
});

export const fileContent = (source: FileSource, caption = '') => media('m.file', source, caption);

export const imageContent = (source: VisualSource, caption = '', drawing?: unknown) => media('m.image', source, caption, {
  ...visualInfo(source), ...(drawing ? { 'io.messenger.drawing': drawing } : {}),
});

export const videoContent = (source: VisualSource & { duration: number }, caption = '') => media('m.video', source, caption, {
  ...visualInfo(source), duration: source.duration,
});

export const audioContent = (source: FileSource & { duration?: number }, caption = '') => media('m.audio', source, caption, {
  ...(source.duration !== undefined ? { duration: source.duration } : {}),
});

export const voiceContent = (source: FileSource & { duration: number; waveform: number[] }): MediaContent => ({
  ...media('m.audio', source, '', { duration: source.duration, 'io.messenger.waveform': source.waveform }),
  'io.messenger.voice': true,
});

export const albumContent = (items: MediaContent[], caption = ''): AlbumContent => ({ msgtype: 'io.messenger.album', body: caption, items });
