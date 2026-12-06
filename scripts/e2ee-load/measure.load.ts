import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DeviceId, initAsync, OlmMachine, UserId } from '@matrix-org/matrix-sdk-crypto-wasm';
import { expect, it } from 'vitest';
import { createCryptoRuntime, type CryptoRuntime, type EngineStart, type OpenedEngine } from '@/features/e2ee/model/cryptoRuntime';
import { decryptEnvelopes, encryptText, type Envelope } from '@/features/e2ee/model/encryptedChats';
import { createCryptoEngine } from '@/features/e2ee/model/engine';
import { trackGroupMembers } from '@/features/e2ee/model/groupKeys';
import { protectHistory } from '@/features/e2ee/model/setup';
import { createRecoveryKey } from '@/shared/auth/deviceRecoveryKey';
import { createClient, type CallRecord, type Client } from './api';
import { loadConfig, type LoadConfig } from './config';
import { markdown, sendNumbers, verdict, type RunSummary, type SendNumbers, type SendTimes } from './stats';

interface Sender {
  username: string;
  userId: string;
  client: Client;
  runtime: CryptoRuntime;
  lastSession: string | null;
}

const READY_MS = 60_000;
const FAILED = new Set(['unavailable', 'integrity-failed', 'lost', 'stopped']);
const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

const openEngine = async (start: EngineStart): Promise<OpenedEngine> => {
  const machine = await OlmMachine.initialize(new UserId(start.userId), new DeviceId(start.deviceId));
  return { engine: createCryptoEngine(machine), stop: async () => { machine.close(); } };
};

const storeKeys = {
  open: async () => ({ key: new Uint8Array(32), since: null, fresh: true }),
  saveSince: async () => undefined,
  saveUser: async () => undefined,
  forgetOthers: async () => undefined,
};

const ready = (runtime: CryptoRuntime, label: string) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => { unsubscribe(); reject(new Error(`${label}: the crypto runtime was not ready after ${READY_MS / 1000} s`)); }, READY_MS);
  const check = () => {
    const { status } = runtime.getState();
    if (status !== 'ready' && !FAILED.has(status)) return;
    clearTimeout(timer);
    unsubscribe();
    if (status === 'ready') resolve();
    else reject(new Error(`${label}: the crypto runtime is ${status}`));
  };
  const unsubscribe = runtime.subscribe(check);
  check();
});

const signIn = async (config: LoadConfig, username: string, records: CallRecord[]): Promise<Sender> => {
  const client = createClient(config.api, username, records, config.http, config.gzip);
  const { userId, sessionId } = await client.login(username, config.password);
  const runtime = createCryptoRuntime({ api: client, storeKeys, lock: async (_name, task) => task(), openEngine });
  runtime.start(sessionId);
  try {
    await ready(runtime, username);
    await protectHistory({ runtime, api: client, reauth: () => client.reauth(config.password) }, createRecoveryKey());
  } catch (error) {
    await runtime.stop();
    await client.logout();
    throw error;
  }
  return { username, userId, client, runtime, lastSession: null };
};

const readUntil = async (reader: Sender, chatId: string, senderId: string, messageId: string, envelope: Envelope, limitMs: number) => {
  const started = performance.now();
  for (;;) {
    reader.runtime.requestSync();
    const [result] = await decryptEnvelopes(reader.runtime, reader.client.send, [{ chatId, senderId, messageId, sentAt: new Date().toISOString(), envelope }]);
    if (result.kind === 'text') return performance.now() - started;
    if (result.kind === 'failed' || performance.now() - started > limitMs) return null;
    await wait(100);
  }
};

const sendOne = async (config: LoadConfig, sender: Sender, reader: Sender, records: CallRecord[], phase: string): Promise<SendNumbers> => {
  const first = records.length;
  sender.client.setPhase(phase);
  const started = performance.now();
  const memberIds = await sender.client.memberIds(config.groupId);
  const listed = performance.now();
  const sealed = await encryptText(sender.runtime, sender.client.send, config.groupId, memberIds, { body: `${phase} from ${sender.username}` });
  const sealedAt = performance.now();
  const messageId = await sender.client.sendMessage(config.groupId, sealed.envelope, sealed.frankingCommitment);
  const acked = performance.now();
  const calls = records.slice(first);
  reader.client.setPhase(`read ${phase}`);
  const decryptMs = await readUntil(reader, config.groupId, sender.userId, messageId, sealed.envelope, config.decryptLimitMs);
  const sessionId = sealed.envelope.session_id;
  const times: SendTimes = {
    sender: sender.username,
    sessionId,
    rotated: sender.lastSession === null ? null : sessionId !== sender.lastSession,
    memberIdsMs: listed - started,
    sealMs: sealedAt - listed,
    messageMs: acked - sealedAt,
    totalMs: acked - started,
    decryptMs,
  };
  sender.lastSession = sessionId;
  return sendNumbers(times, calls);
};

const pickRemoved = (config: LoadConfig, memberIds: string[], senders: Sender[]) => {
  if (config.remove) {
    if (!memberIds.includes(config.remove)) throw new Error(`E2EE_LOAD_REMOVE ${config.remove} is not a member of the group`);
    return config.remove;
  }
  const own = new Set(senders.map((sender) => sender.userId));
  const removable = memberIds.filter((id) => !own.has(id));
  if (!removable.length) throw new Error('the group has no member to remove besides the senders');
  return removable[removable.length - 1];
};

it('measures one share after a member leaves an encrypted group', async () => {
  const config = loadConfig();
  await initAsync();
  const records: CallRecord[] = [];
  const senders: Sender[] = [];
  const startedAt = new Date().toISOString();
  try {
    const setupStarted = performance.now();
    for (const { username } of config.senders) senders.push(await signIn(config, username, records));
    const setupMs = performance.now() - setupStarted;
    const [owner] = senders;
    const before = await owner.client.memberIds(config.groupId);
    const missing = senders.filter((sender) => !before.includes(sender.userId)).map((sender) => sender.username);
    if (missing.length) throw new Error(`not members of the group: ${missing.join(', ')}`);

    const first: SendNumbers[] = [];
    for (const [index, sender] of senders.entries()) {
      sender.client.setPhase('track');
      await trackGroupMembers(sender.runtime, sender.client.send, before);
      first.push(await sendOne(config, sender, senders[(index + 1) % senders.length], records, 'first share'));
    }

    const removed = pickRemoved(config, before, senders);
    owner.client.setPhase('remove');
    const removeStarted = performance.now();
    await owner.client.removeMember(config.groupId, removed);
    const removeMs = performance.now() - removeStarted;

    const afterLeave: SendNumbers[] = [];
    const leaveAt = performance.now();
    for (const [index, sender] of senders.entries()) {
      const due = leaveAt + index * config.spreadMs - performance.now();
      if (due > 0) await wait(due);
      afterLeave.push(await sendOne(config, sender, senders[(index + 1) % senders.length], records, 'after leave'));
    }

    const summary: RunSummary = {
      label: config.label, host: new URL(config.api).host, http: config.http, startedAt, members: before.length, removed, removeMs, setupMs, first, afterLeave,
    };
    const report = markdown(summary);
    const stamp = startedAt.replace(/[:.]/g, '-');
    mkdirSync(config.out, { recursive: true });
    const base = path.join(config.out, `${config.label}-${stamp}`);
    writeFileSync(`${base}.md`, report);
    writeFileSync(`${base}.json`, JSON.stringify({ summary, verdict: verdict(summary), calls: records }, null, 2));
    process.stdout.write(`\n${report}\nWritten to ${base}.md and ${base}.json\n`);
    expect(afterLeave).toHaveLength(senders.length);
  } finally {
    for (const sender of senders) {
      await sender.runtime.stop().catch(() => undefined);
      await sender.client.logout();
    }
  }
});
