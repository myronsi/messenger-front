import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { entryScriptHash, entryScriptUrl, releaseUrl } from './entryScriptHash';

const page = (html: string) => new DOMParser().parseFromString(`<!DOCTYPE html><html><head>${html}</head><body></body></html>`, 'text/html');
const entry = new TextEncoder().encode('console.log("entry")');

describe('entry script hash', () => {
  it('picks the module script that carries integrity', () => {
    const doc = page('<script src="/boot.js"></script><script type="module" src="/@vite/client"></script>'
      + '<script type="module" crossorigin src="https://app.example/assets/index-abc.js" integrity="sha384-x"></script>');
    expect(entryScriptUrl(doc)).toBe('https://app.example/assets/index-abc.js');
  });

  it('hashes the served entry script with SHA-256', async () => {
    const doc = page('<script type="module" src="https://app.example/assets/index-abc.js" integrity="sha384-x"></script>');
    const fetchImpl = vi.fn(async () => new Response(entry.slice())) as unknown as typeof fetch;
    await expect(entryScriptHash(fetchImpl, doc)).resolves.toBe(createHash('sha256').update(entry).digest('hex'));
    expect(fetchImpl).toHaveBeenCalledWith('https://app.example/assets/index-abc.js');
  });

  it('gives no hash without a module script or when the script cannot be loaded', async () => {
    const missing = vi.fn() as unknown as typeof fetch;
    await expect(entryScriptHash(missing, page('<script src="/boot.js"></script>'))).resolves.toBeNull();
    expect(missing).not.toHaveBeenCalled();
    const failing = vi.fn(async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    await expect(entryScriptHash(failing, page('<script type="module" src="https://app.example/a.js"></script>'))).resolves.toBeNull();
  });

  it('links the GitHub release of a version', () => {
    expect(releaseUrl('0.6.42')).toBe('https://github.com/myronsi/messenger-front/releases/tag/v0.6.42');
  });
});
