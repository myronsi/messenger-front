import { describe, expect, it } from 'vitest';
import { albumContent, fileContent, imageContent, MSGTYPE, UPLOAD_LIMITS, voiceContent, type MediaKind } from './content';
import type { EncryptedFile } from './encryptedFile';
import { mediaItems, parseMediaContent, shownAsFile, type DeclaredAttachment } from './parseContent';

const encryptedFile = (url: string): EncryptedFile => ({
  url,
  key: { kty: 'oct', alg: 'A256CTR', key_ops: ['encrypt', 'decrypt'], ext: true, k: 'a'.repeat(43) },
  iv: 'AAAAAAAAAAAAAAAAAAAAAA',
  hashes: { sha256: 'b'.repeat(43) },
  v: 'v2',
});

const declared = (id: string, kind: MediaKind, part: DeclaredAttachment['part'] = null): DeclaredAttachment => ({ id, kind, part });

const file = (url: string, name = 'report.pdf', size = 1200) => ({ file: encryptedFile(url), name, mimetype: 'application/pdf', size });

const roundTrip = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;

describe('encrypted media content', () => {
  it('builds a file message with the name inside and the caption as body', () => {
    const content = fileContent(file('a1'), 'Q3 numbers');
    expect(content).toEqual({
      msgtype: 'm.file', body: 'Q3 numbers', file: encryptedFile('a1'),
      info: { mimetype: 'application/pdf', size: 1200, 'io.messenger.filename': 'report.pdf' },
    });
    expect(parseMediaContent(roundTrip(content), [declared('a1', 'file')])).toEqual(content);
  });

  it('builds the other kinds so later PRs only fill them in', () => {
    const thumbnail = { file: encryptedFile('t1'), info: { mimetype: 'image/webp', size: 3000, w: 480, h: 360 } };
    const image = imageContent({ ...file('a1', 'cat.jpg'), mimetype: 'image/jpeg', w: 4000, h: 3000, thumbnail, thumbhash: 'abc' });
    const album = albumContent([image], 'two cats');
    expect(parseMediaContent(roundTrip(album), [declared('a1', 'image'), declared('t1', 'image', 'thumbnail')])).toEqual(album);
    const voice = voiceContent({ ...file('v1', 'voice.ogg'), mimetype: 'audio/ogg', duration: 3200, waveform: [1, 2, 3] });
    expect(voice).toMatchObject({ msgtype: 'm.audio', 'io.messenger.voice': true, info: { duration: 3200, 'io.messenger.waveform': [1, 2, 3] } });
    expect(parseMediaContent(roundTrip(voice), [declared('v1', 'voice')])).toEqual(voice);
  });

  const own = [declared('a1', 'file')];
  it.each([
    ['an unknown url', fileContent(file('zz')), own],
    ['a part used as the file', fileContent(file('t1')), [declared('t1', 'image', 'thumbnail')]],
    ['a size over the limit of the kind', fileContent({ ...file('a1'), size: UPLOAD_LIMITS.file + 1 }), own],
    ['a v1 file', { ...fileContent(file('a1')), file: { ...encryptedFile('a1'), v: 'v1' } }, own],
    ['another key algorithm', { ...fileContent(file('a1')), file: { ...encryptedFile('a1'), key: { ...encryptedFile('a1').key, alg: 'A128CTR' } } }, own],
    ['a caption that is not text', { ...fileContent(file('a1')), body: 5 }, own],
    ['an unknown msgtype', { ...fileContent(file('a1')), msgtype: 'm.location' }, own],
  ])('refuses %s', (_name, content, attachments) => {
    expect(parseMediaContent(roundTrip(content), attachments)).toBeNull();
  });

  it('refuses dimensions over 16384 px and attachments the content does not name', () => {
    const image = imageContent({ ...file('a1', 'big.png'), mimetype: 'image/png', w: 16385, h: 10 });
    expect(parseMediaContent(roundTrip(image), [declared('a1', 'image')])).toBeNull();
    expect(parseMediaContent(roundTrip(fileContent(file('a1'))), [declared('a1', 'file'), declared('a2', 'file')])).toBeNull();
  });

  it('refuses an album of more than ten or with a file in it', () => {
    const items = Array.from({ length: 11 }, (_, index) => imageContent({ ...file(`i${index}`, 'p.jpg'), mimetype: 'image/jpeg', w: 10, h: 10 }));
    expect(parseMediaContent(roundTrip(albumContent(items)), items.map((_, index) => declared(`i${index}`, 'image')))).toBeNull();
    expect(parseMediaContent(roundTrip(albumContent([fileContent(file('a1'))])), [declared('a1', 'file')])).toBeNull();
  });

  it('shows an item as a plain file download when the declared kind and the msgtype disagree', () => {
    const image = imageContent({ ...file('a1', 'cat.jpg'), mimetype: 'image/jpeg', w: 10, h: 10 });
    expect(shownAsFile(image, 'image')).toBe(image);
    const shown = shownAsFile(image, 'file');
    expect(shown).toEqual({ msgtype: 'm.file', body: '', file: image.file, info: { mimetype: 'application/octet-stream', size: 1200, 'io.messenger.filename': 'cat.jpg' } });
    const voice = voiceContent({ ...file('v1', 'v.ogg'), mimetype: 'audio/ogg', duration: 1, waveform: [] });
    expect(shownAsFile(voice, 'audio').msgtype).toBe('m.file');
    expect(shownAsFile(fileContent(file('a1')), 'image').msgtype).toBe(MSGTYPE.file);
  });

  it('lists the items of a single file and of an album', () => {
    const one = fileContent(file('a1'));
    expect(mediaItems(one)).toEqual([one]);
    expect(mediaItems(albumContent([one, one]))).toHaveLength(2);
  });

  it('takes a drawing on a photo only when it is a well-formed drawing', () => {
    const image = { file: encryptedFile('a1'), name: 'a.webp', mimetype: 'image/webp', size: 10, w: 4, h: 3 };
    const drawing = { version: 1, items: [{ type: 'stroke', color: '#ef4444', width: 0.01, points: [0.1, 0.2, 0.3, 0.4] },
      { type: 'text', color: '#ffffff', x: 0.5, y: 0.5, size: 0.05, text: 'hi' }] };
    const files = [declared('a1', 'image')];
    expect(parseMediaContent(roundTrip(imageContent(image, '', drawing)), files)).not.toBeNull();
    for (const bad of [
      { ...drawing, version: 2 },
      { version: 1, items: [{ type: 'stroke', color: 'url(https://example.com/x)', width: 0.01, points: [0.1, 0.2] }] },
      { version: 1, items: [{ type: 'stroke', color: '#ffffff', width: 0.01, points: [0.1, 2] }] },
      { version: 1, items: [{ type: 'text', color: '#ffffff', x: 0.5, y: 0.5, size: 0.05, text: 'x'.repeat(201) }] },
      { version: 1, items: [{ type: 'image', color: '#ffffff' }] },
    ]) expect(parseMediaContent(roundTrip(imageContent(image, '', bad)), files)).toBeNull();
  });
});
