import { imageContent } from '@/shared/e2eeMedia/content';
import { prepareImageForEncryption } from '@/shared/lib/prepareImage';
import type { Drawing } from '@/shared/ui/drawing/model';
import type { EncryptedItem, PartBlob } from './encryptedItem';
import { getLocalUploadFileType } from './uploadFileType';

const EXTENSIONS: Record<string, string> = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif' };

export const isImageFile = (file: File) => getLocalUploadFileType(file.name, file.type) === 'image';

const imageName = (name: string, type: string) => {
  const base = (name || 'image').replace(/\.[^.]+$/, '') || 'image';
  return `${base}.${EXTENSIONS[type] ?? 'img'}`;
};

export const prepareImageItem = async (file: File, drawing?: Drawing): Promise<EncryptedItem | null> => {
  const prepared = await prepareImageForEncryption(file);
  if (!prepared) return null;
  const parts: PartBlob[] = [
    ...(prepared.thumbnail ? [{ part: 'thumbnail' as const, ...prepared.thumbnail }] : []),
    ...(prepared.display ? [{ part: 'display' as const, ...prepared.display }] : []),
  ];
  return {
    kind: 'image',
    parts,
    original: new File([prepared.blob], imageName(file.name, prepared.mimetype), { type: prepared.mimetype }),
    content: (source, caption, uploaded) => imageContent({
      ...source, w: prepared.w, h: prepared.h, thumbnail: uploaded.thumbnail, display: uploaded.display, thumbhash: prepared.thumbhash,
    }, caption, drawing),
  };
};
