import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addHtmlIntegrity, compareHashes, formatHashesFile, hashDist, holdsOriginal, importPushBundleFirst, integrityTargets, npmVersion, parseHashesFile, publicEnv,
  pushBundleFile, sriSha384,
} from '../../scripts/web-trust.mjs';

const entry = Buffer.from('import "./chunk.js";');
const chunk = Buffer.from('export const value = 1;');
const css = Buffer.from('body{margin:0}');
const assets: Record<string, Buffer> = { '/assets/index-a.js': entry, '/assets/chunk-b.js': chunk, '/assets/index-c.css': css };
const sri = (data: Buffer) => `sha384-${createHash('sha384').update(data).digest('base64')}`;

const html = `<!DOCTYPE html><html><head>
<script src="/boot.js"></script>
<script type="module" crossorigin src="/assets/index-a.js"></script>
<link rel="modulepreload" crossorigin href="/assets/chunk-b.js">
<link rel="stylesheet" href="/assets/index-c.css">
<link rel="manifest" href="/manifest.webmanifest">
<script type="module" src="https://cdn.example/other.js"></script>
</head><body></body></html>`;

const folders: string[] = [];
afterEach(() => { folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })); });

describe('web trust build helpers', () => {
  it('computes the SRI value of an asset', () => {
    expect(sriSha384(entry)).toBe(sri(entry));
    expect(sriSha384(entry)).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
  });

  it('adds integrity to the entry script, the module preloads and the stylesheets of index.html', () => {
    const result = addHtmlIntegrity(html, (url) => assets[url] ?? null);
    expect(result).toContain(`<script type="module" crossorigin src="/assets/index-a.js" integrity="${sri(entry)}"></script>`);
    expect(result).toContain(`<link rel="modulepreload" crossorigin href="/assets/chunk-b.js" integrity="${sri(chunk)}">`);
    expect(result).toContain(`<link crossorigin rel="stylesheet" href="/assets/index-c.css" integrity="${sri(css)}">`);
    expect(result).toContain('<script src="/boot.js"></script>');
    expect(result).toContain('<link rel="manifest" href="/manifest.webmanifest">');
    expect(result).toContain('<script type="module" src="https://cdn.example/other.js"></script>');
    expect(integrityTargets(result).filter((target) => target.integrity)).toHaveLength(3);
    expect(addHtmlIntegrity(result, (url) => (url in assets ? Buffer.from('changed') : null))).toBe(result);
  });

  it('puts integrity before the end of a self-closing tag', () => {
    expect(addHtmlIntegrity('<link rel="modulepreload" href="/assets/chunk-b.js"  />', (url) => assets[url] ?? null))
      .toBe(`<link crossorigin rel="modulepreload" href="/assets/chunk-b.js" integrity="${sri(chunk)}"  />`);
  });

  it('writes a hashes file that parses back and detects a changed list', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'web-trust-'));
    folders.push(folder);
    mkdirSync(path.join(folder, 'assets'));
    writeFileSync(path.join(folder, 'index.html'), html);
    writeFileSync(path.join(folder, 'assets', 'index-a.js'), entry);
    writeFileSync(path.join(folder, 'assets', 'chunk-b.js'), chunk);
    const files = hashDist(folder);
    expect(files.map((file) => file.path)).toEqual(['assets/chunk-b.js', 'assets/index-a.js', 'index.html']);
    expect(files[1].sha256).toBe(createHash('sha256').update(entry).digest('hex'));

    const env = publicEnv({ VITE_WS_URL: 'wss://chat.example/api', HOME: '/root', VITE_BASE_URL: 'https://chat.example/api/v2', VITE_CLIENT_API_VERSION: '' });
    expect(Object.keys(env)).toEqual(['VITE_BASE_URL', 'VITE_CLIENT_API_VERSION', 'VITE_WS_URL']);
    const text = formatHashesFile({ tag: 'v0.6.43', commit: 'c80b061a6e5a5683e1ae16c9f22eb6a4702570ea', node: 'v22.23.5', npm: '10.9.9', env }, files);
    expect(text).toContain(`${files[1].sha256}  assets/index-a.js\n`);
    expect(text).toContain('env: VITE_CLIENT_API_VERSION=\n');

    const parsed = parseHashesFile(text);
    expect(parsed).toMatchObject({ tag: 'v0.6.43', node: 'v22.23.5', npm: '10.9.9', env });
    expect(parsed.files).toEqual(files);
    expect(() => parseHashesFile(text.replace(files[0].sha256, files[1].sha256))).toThrow('list-sha256');
  });

  it('lists missing, changed and extra files', () => {
    const a = '0'.repeat(64);
    const b = '1'.repeat(64);
    const expected = [{ path: 'index.html', sha256: a }, { path: 'assets/a.js', sha256: a }, { path: 'sw.js', sha256: a }];
    const actual = [{ path: 'index.html', sha256: a }, { path: 'assets/a.js', sha256: b }, { path: 'assets/new.js', sha256: a }];
    expect(compareHashes(expected, actual)).toEqual(['changed  assets/a.js', 'missing  sw.js', 'extra    assets/new.js']);
  });

  it('accepts a differently compressed copy only when it unpacks to the listed file', () => {
    const files = [{ path: 'assets/index-a.js', sha256: createHash('sha256').update(entry).digest('hex') }];
    expect(holdsOriginal('assets/index-a.js.gz', gzipSync(entry, { level: 1 }), files)).toBe(true);
    expect(holdsOriginal('assets/index-a.js.br', brotliCompressSync(entry), files)).toBe(true);
    expect(holdsOriginal('assets/index-a.js.gz', gzipSync(chunk), files)).toBe(false);
    expect(holdsOriginal('assets/index-a.js.gz', Buffer.from('not gzip'), files)).toBe(false);
    expect(holdsOriginal('assets/other.js.gz', gzipSync(entry), files)).toBe(false);
    expect(holdsOriginal('assets/index-a.js', entry, files)).toBe(false);
  });

  it('reads the npm version from the npm that runs the script or from the npm next to node', () => {
    expect(npmVersion({ npm_config_user_agent: 'npm/10.9.9 node/v22.23.5 linux x64 workspaces/false' }, '/nowhere/node')).toBe('10.9.9');
    const folder = mkdtempSync(path.join(tmpdir(), 'web-trust-npm-'));
    folders.push(folder);
    mkdirSync(path.join(folder, 'lib', 'node_modules', 'npm'), { recursive: true });
    mkdirSync(path.join(folder, 'bin'));
    writeFileSync(path.join(folder, 'lib', 'node_modules', 'npm', 'package.json'), JSON.stringify({ version: '11.1.0' }));
    expect(npmVersion({ npm_config_user_agent: 'pnpm/9.0.0 node/v22.23.5' }, path.join(folder, 'bin', 'node'))).toBe('11.1.0');
    expect(npmVersion({}, path.join(folder, 'bin', 'node'))).toBe('11.1.0');
    expect(() => npmVersion({}, path.join(folder, 'node'))).toThrow('npm was not found');
  });

  it('names the push bundle by the hash of its content', () => {
    const code = 'var messengerE2eePush = 1;';
    expect(pushBundleFile(code)).toBe(`assets/e2ee-push-${createHash('sha256').update(code).digest('hex').slice(0, 10)}.js`);
    expect(pushBundleFile(`${code} `)).not.toBe(pushBundleFile(code));
  });

  it('makes the service worker import the push bundle first and refuses a build without it', () => {
    expect(importPushBundleFirst(['/notification-worker.js'], '/assets/e2ee-push-0123456789.js'))
      .toEqual(['/assets/e2ee-push-0123456789.js', '/notification-worker.js']);
    expect(importPushBundleFirst(['/notification-worker.js', '/assets/e2ee-push-0123456789.js'], '/assets/e2ee-push-0123456789.js'))
      .toEqual(['/assets/e2ee-push-0123456789.js', '/notification-worker.js']);
    expect(() => importPushBundleFirst(['/notification-worker.js'], undefined)).toThrow('the push bundle was not built');
  });
});
