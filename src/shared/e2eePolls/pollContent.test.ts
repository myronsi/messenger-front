import { describe, expect, it } from 'vitest';
import { decodeBase64, decryptSecret } from '@/shared/lib/secretCipher';
import { parsePollContent, pollCreateOf, PollNotSealable, sealPoll } from './pollContent';
import { ANSWER_BLOCK, ANSWER_NAME, openAnswer, padAnswer } from './quizAnswer';

const base = { question: ' Where? ', options: ['Café', ' Park '], multiple_answers: true, anonymous: false };

describe('sealed poll content', () => {
  it('puts the poll and a fresh poll key in the envelope, and only the cleartext the server needs next to it', async () => {
    const first = await sealPoll({ ...base, close_at: '2026-12-07T10:00:00Z' });
    const second = await sealPoll(base);
    expect(first.content).toMatchObject({
      msgtype: 'io.messenger.poll', body: '📊 Where?', question: 'Where?', options: ['Café', 'Park'], multiple_answers: true, anonymous: false, quiz: false,
    });
    expect(first.content.poll_key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(decodeBase64(first.content.poll_key)).toHaveLength(32);
    expect(first.content.poll_key).not.toBe(second.content.poll_key);
    expect(first.content.sealed_answer).toBeUndefined();
    expect(first.sealedPoll).toEqual({ anonymous: false, quiz: false, close_at: '2026-12-07T10:00:00Z' });
    expect(parsePollContent({ ...first.content })).toEqual(first.content);
  });

  it('seals the quiz answer with a reveal key that only travels to the server', async () => {
    const { content, sealedPoll } = await sealPoll({ ...base, anonymous: true, quiz: { correct_option: 1, explanation: 'Fresh air' } });
    expect(content.quiz).toBe(true);
    expect(content.multiple_answers).toBe(false);
    expect(JSON.stringify(content)).not.toContain('Fresh air');
    expect(JSON.stringify(content)).not.toContain(sealedPoll.reveal_key);
    expect(sealedPoll).toMatchObject({ anonymous: true, quiz: true });
    expect(sealedPoll.reveal_key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const padded = await decryptSecret(content.sealed_answer!, decodeBase64(sealedPoll.reveal_key!), ANSWER_NAME);
    expect(new TextEncoder().encode(padded)).toHaveLength(ANSWER_BLOCK);
    expect(await openAnswer(content.sealed_answer, sealedPoll.reveal_key, 2)).toEqual({ correct_option: 1, explanation: 'Fresh air' });
  });

  it('keeps the answer closed without the right reveal key', async () => {
    const { content } = await sealPoll({ ...base, quiz: { correct_option: 0 } });
    const other = await sealPoll({ ...base, quiz: { correct_option: 0 } });
    expect(await openAnswer(content.sealed_answer, null, 2)).toBeNull();
    expect(await openAnswer(content.sealed_answer, other.sealedPoll.reveal_key, 2)).toBeNull();
    expect(await openAnswer(content.sealed_answer, 'short', 2)).toBeNull();
  });

  it('refuses an answer outside the options once opened', async () => {
    const { content, sealedPoll } = await sealPoll({ ...base, options: ['a', 'b', 'c'], quiz: { correct_option: 2 } });
    expect(await openAnswer(content.sealed_answer, sealedPoll.reveal_key, 2)).toBeNull();
  });

  it('pads the answer to whole 1 KiB blocks', () => {
    expect(new TextEncoder().encode(padAnswer({ correct_option: 0 }))).toHaveLength(1024);
    expect(new TextEncoder().encode(padAnswer({ correct_option: 0, explanation: '\u0001'.repeat(200) }))).toHaveLength(2048);
  });

  it('checks the lengths and options on the device', async () => {
    const refused = [
      { ...base, question: 'q'.repeat(301) },
      { ...base, question: '  ' },
      { ...base, options: ['only'] },
      { ...base, options: Array.from({ length: 11 }, (_, index) => `o${index}`) },
      { ...base, options: ['a', 'b'.repeat(101)] },
      { ...base, options: ['a', 'a'] },
      { ...base, quiz: { correct_option: 2 } },
      { ...base, quiz: { correct_option: 0, explanation: 'e'.repeat(201) } },
    ];
    for (const create of refused) await expect(sealPoll(create)).rejects.toBeInstanceOf(PollNotSealable);
    await expect(sealPoll({ ...base, question: '😀'.repeat(300), options: ['a', '🙂'.repeat(100)] })).resolves.toBeTruthy();
  });

  it('reads only well-formed poll content', async () => {
    const { content } = await sealPoll({ ...base, quiz: { correct_option: 0 } });
    const good = { ...content } as Record<string, unknown>;
    expect(parsePollContent(good)).toEqual(content);
    for (const broken of [
      { ...good, msgtype: 'm.text' }, { ...good, options: ['a'] }, { ...good, poll_key: 'abc' }, { ...good, quiz: 'yes' },
      { ...good, multiple_answers: true }, { ...good, sealed_answer: undefined }, { ...good, quiz: false }, { ...good, question: 'q'.repeat(301) },
    ]) expect(parsePollContent(broken)).toBeNull();
    expect(parsePollContent(undefined)).toBeNull();
  });

  it('forwards as a new poll, and a quiz only with its answer', async () => {
    const { content } = await sealPoll({ ...base, quiz: { correct_option: 1, explanation: 'x' } });
    expect(pollCreateOf(content, null)).toBeNull();
    const create = pollCreateOf(content, { correct_option: 1, explanation: 'x' })!;
    const forwarded = await sealPoll(create);
    expect(forwarded.content.poll_key).not.toBe(content.poll_key);
    expect(forwarded.sealedPoll.reveal_key).toBeTruthy();
    const plain = (await sealPoll(base)).content;
    expect(pollCreateOf(plain, null)).toEqual({ question: 'Where?', options: ['Café', 'Park'], multiple_answers: true, anonymous: false });
  });
});
