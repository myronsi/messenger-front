import { beforeEach, describe, expect, it } from 'vitest';
import { clearAccountStorage } from './accountStorage';
import { copyAndWipe, dropSignInPrf, holdSignInPrf, takeSignInPrf } from './historyUnlockPrf';

const output = () => Uint8Array.from([1, 2, 3, 4]);
const wiped = (bytes: Uint8Array) => bytes.every((byte) => byte === 0);

describe('held sign-in PRF result', () => {
  beforeEach(() => dropSignInPrf());

  it('hands the result over once', () => {
    holdSignInPrf('cred', output(), 1_000);
    expect(takeSignInPrf(2_000)).toEqual({ credentialId: 'cred', output: output() });
    expect(takeSignInPrf(2_000)).toBeNull();
  });

  it('wipes a result that waited longer than five minutes, or that a newer sign-in replaced', () => {
    const old = output();
    holdSignInPrf('old', old, 0);
    const newer = output();
    holdSignInPrf('new', newer, 0);
    expect(wiped(old)).toBe(true);
    expect(takeSignInPrf(5 * 60_000 + 1)).toBeNull();
    expect(wiped(newer)).toBe(true);
  });

  it('wipes the result when dropped', () => {
    const bytes = output();
    holdSignInPrf('cred', bytes);
    dropSignInPrf();
    expect(wiped(bytes)).toBe(true);
    expect(takeSignInPrf()).toBeNull();
  });

  it('wipes the result when the account is cleared at sign-out or account deletion (L139)', () => {
    const bytes = output();
    holdSignInPrf('cred', bytes);
    clearAccountStorage();
    expect(wiped(bytes)).toBe(true);
    expect(takeSignInPrf()).toBeNull();
  });

  it('copies a buffer or a view and wipes the source', () => {
    const buffer = output().buffer;
    expect([...copyAndWipe(buffer)]).toEqual([1, 2, 3, 4]);
    expect(wiped(new Uint8Array(buffer))).toBe(true);
    const whole = Uint8Array.from([9, 1, 2, 9]);
    expect([...copyAndWipe(whole.subarray(1, 3))]).toEqual([1, 2]);
    expect([...whole]).toEqual([9, 0, 0, 9]);
  });
});
