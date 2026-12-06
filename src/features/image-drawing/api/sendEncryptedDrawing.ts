import { createTempMessageId } from '@/shared/api/tempMessageId';
import { decryptedSourceBlob } from '@/shared/e2eeMedia/decryptedSource';
import type { Drawing, ImageDrawingTarget } from '@/shared/ui/drawing';

export type EncryptedSend = (request: { url: string; formData: FormData }) => Promise<unknown>;

export const encryptedDrawingSender = (upload: EncryptedSend) => async (target: ImageDrawingTarget, drawing: Drawing) => {
  const blob = await decryptedSourceBlob(target.url);
  const clientTempId = String(createTempMessageId());
  const formData = new FormData();
  formData.append('file', new File([blob], target.name || 'image', { type: blob.type }));
  formData.append('drawings', JSON.stringify([drawing]));
  formData.append('client_temp_id', clientTempId);
  formData.append('reply_to', String(target.messageId));
  const created = await upload({ url: '/messages/upload', formData });
  return { clientTempId, created };
};
