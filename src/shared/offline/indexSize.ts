import { createDeviceOfflineKeys } from './cipher';
import { memoryBackend } from './memoryBackend';
import { createOfflineDb, type OfflineMessage } from './offlineDb';

export interface IndexSize {
  messages: number;
  tokens: number;
  indexBytes: number;
  recordBytes: number;
}

const CHAT = '1000000000000000001';
const PRIMARY_KEY_BYTES = CHAT.length + 20;
const BATCH = 500;

const ENGLISH = [
  'the', 'to', 'and', 'you', 'it', 'is', 'that', 'for', 'on', 'we', 'are', 'have', 'with', 'this', 'just', 'what', 'will', 'can', 'not',
  'yes', 'okay', 'thanks', 'tomorrow', 'today', 'meeting', 'later', 'time', 'think', 'good', 'know', 'need', 'about', 'there', 'when',
  'would', 'could', 'should', 'really', 'something', 'everything', 'message', 'picture', 'weekend', 'evening', 'morning', 'birthday',
  'restaurant', 'appointment', 'information', 'unfortunately', 'definitely', 'interesting', 'presentation', 'conversation', 'tickets',
  'train', 'station', 'airport', 'holiday', 'project', 'deadline', 'document', 'download', 'question', 'answer', 'problem', 'solution',
];

const GERMAN = [
  'ich', 'und', 'die', 'der', 'das', 'ist', 'nicht', 'du', 'wir', 'mit', 'auf', 'ein', 'eine', 'aber', 'noch', 'schon', 'heute', 'morgen',
  'gleich', 'später', 'danke', 'genau', 'vielleicht', 'eigentlich', 'wahrscheinlich', 'natürlich', 'Termin', 'Besprechung', 'Wochenende',
  'Geburtstag', 'Bahnhof', 'Flughafen', 'Urlaub', 'Arbeit', 'Kollegen', 'Wohnung', 'Einkaufsliste', 'Weltmeisterschaft', 'Fußballspiel',
  'Krankenversicherung', 'Steuererklärung', 'Kindergarten', 'Straßenbahn', 'Hausaufgaben', 'Zahnarzttermin', 'Rechnung', 'Unterlagen',
  'Abendessen', 'Frühstück', 'Fahrkarte', 'Verspätung', 'Baustelle', 'Nachricht', 'Telefonnummer', 'Entschuldigung', 'Überraschung',
];

const RUSSIAN = [
  'я', 'и', 'в', 'не', 'на', 'что', 'ты', 'мы', 'это', 'да', 'нет', 'как', 'так', 'уже', 'ещё', 'сегодня', 'завтра', 'потом', 'спасибо',
  'хорошо', 'конечно', 'наверное', 'вообще', 'сейчас', 'встреча', 'работа', 'выходные', 'вечером', 'утром', 'день', 'рождения',
  'ресторан', 'вокзал', 'аэропорт', 'отпуск', 'проект', 'документы', 'сообщение', 'фотография', 'приложение', 'перезвоню', 'опаздываю',
  'договорились', 'пожалуйста', 'поздравляю', 'интересно', 'обязательно', 'информация', 'возможность', 'предложение', 'расписание',
  'электричка', 'остановка', 'магазин', 'продукты', 'квартира', 'соседи', 'праздник', 'чемпионат', 'футбол', 'новости', 'погода',
];

const LANGUAGES = [ENGLISH, GERMAN, RUSSIAN];

const random = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
};

const pick = (next: () => number, size: number) => Math.min(size - 1, Math.floor(size * next() ** 2));

export const syntheticTexts = (count: number, seed = 7) => {
  const next = random(seed);
  return Array.from({ length: count }, (_, index) => {
    const words = LANGUAGES[index % LANGUAGES.length];
    const length = 1 + Math.floor(next() * 14);
    const text = Array.from({ length }, () => words[pick(next, words.length)]).join(' ');
    return next() < 0.03 ? `${text} https://example.com/${Math.floor(next() * 1e6)}` : text;
  });
};

export const measureIndexSize = async (texts: string[], pieces: boolean): Promise<IndexSize> => {
  const backend = memoryBackend();
  const db = createOfflineDb(backend, await createDeviceOfflineKeys(), undefined, (_chat, message) => message.decrypted_text ?? null);
  const message = (text: string, index: number): OfflineMessage => {
    const id = String(1000000000000000000n + BigInt(index));
    const base = {
      id, chat_id: CHAT, sender_id: '1000000000000000042', sender: 'Anna Example', sender_username: 'anna', type: 'message',
      timestamp: '2026-12-05T10:00:00.000Z', created_at: '2026-12-05T10:00:00.000Z', read_by: [], reactions: [], is_deleted: false,
    };
    return pieces ? { ...base, content: '', encrypted: { ciphertext: `c${index}` }, decrypted_text: text } : { ...base, content: text };
  };
  for (let start = 0; start < texts.length; start += BATCH) {
    await db.storeMessages(CHAT, texts.slice(start, start + BATCH).map((text, offset) => message(text, start + offset)));
  }
  const records = await backend.readBefore(CHAT, null, Infinity);
  const tokens = records.reduce((total, record) => total + record.tokens.length, 0);
  const indexBytes = records.reduce((total, record) => total + record.tokens.reduce((sum, token) => sum + 2 * token.length + PRIMARY_KEY_BYTES, 0), 0);
  const recordBytes = records.reduce((total, record) => total + record.sealed.data.byteLength, 0);
  return { messages: records.length, tokens, indexBytes, recordBytes };
};
