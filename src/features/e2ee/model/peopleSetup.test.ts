import { describe, expect, it, vi } from 'vitest';
import type { CryptoEngine } from './engine';
import { peopleWithoutSetup } from './peopleSetup';

const runtime = { use: <T,>(task: (engine: CryptoEngine, userId: string) => Promise<T>) => task({} as CryptoEngine, '@7:chat.example') };

describe('peopleWithoutSetup', () => {
  it('names the picked people the server shows no cross-signing key for', async () => {
    const query = vi.fn(async () => new Set(['@11:chat.example']));
    expect(await peopleWithoutSetup(runtime, ['11', '12'], query)).toEqual(['12']);
    expect(query).toHaveBeenCalledWith(['@11:chat.example', '@12:chat.example']);
  });

  it('counts someone it cannot look up as maybe not set up, without asking the server for them', async () => {
    const query = vi.fn(async () => new Set(['@11:chat.example']));
    expect(await peopleWithoutSetup(runtime, ['-4', '11'], query)).toEqual(['-4']);
    expect(query).toHaveBeenCalledWith(['@11:chat.example']);
    expect(await peopleWithoutSetup(runtime, ['-4'], query)).toEqual(['-4']);
    expect(query).toHaveBeenCalledTimes(1);
  });
});
