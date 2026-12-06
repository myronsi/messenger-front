export const IMPORT_HEADER_MSGTYPE = 'io.messenger.import.header';

const SENDER_KEY = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_NAME = 128;
const MAX_SENDERS = 201;

export interface ImportHeader {
  importId: string;
  senders: Record<string, string>;
}

export const importHeaderContent = ({ importId, senders }: ImportHeader, body: string): Record<string, unknown> => ({
  msgtype: IMPORT_HEADER_MSGTYPE, body, import_id: importId, senders: { ...senders },
});

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export const readImportHeader = (value: unknown): ImportHeader | null => {
  if (!isRecord(value) || value.msgtype !== IMPORT_HEADER_MSGTYPE || typeof value.import_id !== 'string' || !isRecord(value.senders)) return null;
  const entries = Object.entries(value.senders)
    .filter((entry): entry is [string, string] => SENDER_KEY.test(entry[0]) && typeof entry[1] === 'string');
  if (!entries.length || entries.length > MAX_SENDERS) return null;
  return { importId: value.import_id, senders: Object.fromEntries(entries.map(([key, name]) => [key, name.slice(0, MAX_NAME)])) };
};
