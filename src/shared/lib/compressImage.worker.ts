import { compressImageForUpload } from './compressImage';
import { prepareImage } from './prepareImage';

interface Request { id: number; file: File; prepare?: boolean; clean?: boolean }

const trustedOrigin = (origin: string) => origin === '' || origin === self.location.origin;

const isRequest = (data: unknown): data is Request => {
  const value = data as Partial<Request> | null;
  return !!value && Number.isInteger(value.id) && value.file instanceof File;
};

self.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (!trustedOrigin(event.origin) || !isRequest(event.data)) return;
  const { id, file, prepare, clean } = event.data;
  if (prepare) {
    void prepareImage(file, clean === true).then((prepared) => self.postMessage({ id, prepared }), () => self.postMessage({ id, prepared: null }));
    return;
  }
  compressImageForUpload(file).then(
    (out) => self.postMessage({ id, file: out, changed: out !== file }),
    () => self.postMessage({ id, file, changed: false }),
  );
});
