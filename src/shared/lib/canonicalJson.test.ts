import { describe, expect, it } from 'vitest';
import { canonicalJson } from './canonicalJson';

describe('canonicalJson', () => {
  it('sorts keys at every level and leaves out spaces and missing values', () => {
    const value = { b: 1, a: { d: [3, { z: true, y: null }], c: 'x' }, e: undefined };
    expect(canonicalJson(value)).toBe('{"a":{"c":"x","d":[3,{"y":null,"z":true}]},"b":1}');
  });

  it('sorts keys as text, digits included', () => {
    expect(canonicalJson({ 10: 'a', 9: 'b', B: 1, a: 2 })).toBe('{"10":"a","9":"b","B":1,"a":2}');
  });

  it('writes text the way the server canonicalizes it', () => {
    const text = 'Привет "x" \\ <b>&\n\t\u0001 😀';
    expect(canonicalJson({ t: text })).toBe('{"t":"Привет \\"x\\" \\\\ <b>&\\n\\t\\u0001 😀"}');
  });

  it('refuses numbers JSON cannot hold', () => {
    expect(() => canonicalJson({ n: Number.NaN })).toThrow();
  });
});
