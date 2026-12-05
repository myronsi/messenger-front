import { DamagedFile, decryptFile, encryptFile, type EncryptedFileInfo } from './encryptedFile';

type Request =
  | { id: number; op: 'encrypt'; blob: Blob }
  | { id: number; op: 'decrypt'; blob: Blob; info: EncryptedFileInfo; type: string };

const trustedOrigin = (origin: string) => origin === '' || origin === self.location.origin;

const isRequest = (data: unknown): data is Request => {
  const value = data as Partial<Request> | null;
  if (!value || !Number.isInteger(value.id) || !(value.blob instanceof Blob)) return false;
  return value.op === 'encrypt' || (value.op === 'decrypt' && typeof value.info === 'object' && typeof value.type === 'string');
};

const run = (request: Request) => (request.op === 'encrypt'
  ? encryptFile(request.blob, (done) => self.postMessage({ id: request.id, progress: done }))
  : decryptFile(request.blob, request.info, request.type));

self.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (!trustedOrigin(event.origin) || !isRequest(event.data)) return;
  const { id } = event.data;
  run(event.data).then(
    (result) => self.postMessage({ id, result }),
    (error: unknown) => self.postMessage({ id, error: error instanceof DamagedFile ? 'damaged' : 'failed' }),
  );
});
