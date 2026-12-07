import { describe, expect, it } from 'vitest';
import { encryptionStart } from './encryptionStart';
import type { Message } from './types';

const text = (id: string): Message => ({ id, sender: 'Anna', content: id, timestamp: '2026-12-07T10:00:00Z', type: 'message', read_by: [] });
const system = (id: string, kind: string): Message => ({ ...text(id), content: '', system_event: { kind } as Message['system_event'] });

describe('encryptionStart', () => {
  it('asks for the start notice in an encrypted chat without a switch line once the history reached its start', () => {
    expect(encryptionStart([text('1'), text('2')], true, false).notice).toBe(true);
    expect(encryptionStart([], true, false).notice).toBe(true);
  });

  it('asks for none in a plain chat, before the start is loaded, or when the server wrote a switch line', () => {
    expect(encryptionStart([text('1')], false, false).notice).toBe(false);
    expect(encryptionStart([text('1')], true, true).notice).toBe(false);
    expect(encryptionStart([text('1'), system('2', 'encryption_enabled'), text('3')], true, false).notice).toBe(false);
  });

  it('counts only real messages above a switch line, so a group created encrypted starts with the notice', () => {
    const created = encryptionStart([system('1', 'group_created'), system('2', 'encryption_enabled'), text('3')], true, false);
    expect(created.contentBefore(1)).toBe(false);
    const switched = encryptionStart([system('1', 'group_created'), text('2'), system('3', 'member_joined'), system('4', 'encryption_enabled')], true, false);
    expect(switched.contentBefore(3)).toBe(true);
    expect(encryptionStart([system('1', 'encryption_enabled')], true, true).contentBefore(0)).toBe(true);
  });
});
