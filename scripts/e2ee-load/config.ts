import { readFileSync } from 'node:fs';
import type { HttpVersion } from './transport';

export interface SeededSender {
  id: string;
  username: string;
}

export interface LoadConfig {
  api: string;
  password: string;
  groupId: string;
  senders: SeededSender[];
  remove: string | null;
  spreadMs: number;
  decryptLimitMs: number;
  label: string;
  out: string;
  http: HttpVersion;
  gzip: boolean;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export const allowedApi = (url: string) => {
  const { hostname, protocol } = new URL(url);
  if (LOCAL_HOSTS.has(hostname) || hostname.endsWith('.localhost')) return true;
  return protocol === 'https:' && hostname.split('.').includes('staging');
};

const required = (env: Record<string, string | undefined>, name: string) => {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const positive = (env: Record<string, string | undefined>, name: string, fallback: number) => {
  const value = Number(env[name] ?? fallback);
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a number of 0 or more`);
  return value;
};

export const loadConfig = (env: Record<string, string | undefined> = process.env, read = (path: string) => readFileSync(path, 'utf8')): LoadConfig => {
  const api = required(env, 'E2EE_LOAD_API').replace(/\/+$/, '');
  if (!allowedApi(api)) throw new Error('E2EE_LOAD_API must be a local stack or an https staging host');
  const passwordFile = env.LOADTEST_PASSWORD_FILE?.trim();
  const password = (passwordFile ? read(passwordFile) : env.LOADTEST_PASSWORD ?? '').trim();
  if (password.length < 16) throw new Error('LOADTEST_PASSWORD_FILE or LOADTEST_PASSWORD must hold the seed password (16 characters or more)');
  const seed = JSON.parse(read(required(env, 'E2EE_LOAD_SEED'))) as { encrypted_group_id?: string; senders?: SeededSender[] };
  if (!seed.encrypted_group_id || !seed.senders?.length) throw new Error('E2EE_LOAD_SEED is not an output file of loadtest/seed -e2ee-group');
  const secure = api.startsWith('https:');
  const http = env.E2EE_LOAD_HTTP?.trim() || (secure ? '2' : '1.1');
  if (http !== '2' && http !== '1.1') throw new Error('E2EE_LOAD_HTTP must be 2 or 1.1');
  if (http === '2' && !secure) throw new Error('E2EE_LOAD_HTTP=2 needs an https API');
  const count = Number(env.E2EE_LOAD_SENDERS ?? seed.senders.length);
  if (!Number.isInteger(count) || count < 2 || count > seed.senders.length) {
    throw new Error(`E2EE_LOAD_SENDERS must be between 2 and ${seed.senders.length}`);
  }
  return {
    api,
    password,
    groupId: seed.encrypted_group_id,
    senders: seed.senders.slice(0, count),
    remove: env.E2EE_LOAD_REMOVE?.trim() || null,
    spreadMs: positive(env, 'E2EE_LOAD_SPREAD_MS', 6_000),
    decryptLimitMs: positive(env, 'E2EE_LOAD_DECRYPT_LIMIT_MS', 30_000),
    label: env.E2EE_LOAD_LABEL?.trim() || 'run',
    out: env.E2EE_LOAD_OUT?.trim() || 'scripts/e2ee-load/out',
    http,
    gzip: env.E2EE_LOAD_GZIP === '1',
  };
};
