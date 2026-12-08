import { deriveRecoveryVerifier } from '@/shared/auth/deviceRecoveryKey';
import { getAccessToken } from '@/shared/auth/session';
import type { SignupPasskey, SignupProtection } from '@/shared/auth/signupProtection';
import { getTokenSession, getTokenSubject } from '@/shared/auth/tokenClaims';
import { isOnboardingClosed } from '@/shared/lib/e2eeOnboarding';
import { requestE2eeSetupRefresh } from '@/shared/lib/e2eeSetupState';
import { reauthWithRecoveryKey } from './accountApi';
import { RuntimeNotReady, type CryptoRuntime, type RuntimeStatus } from './cryptoRuntime';
import { markSetupStarted } from './interruptedSetup';
import { keyApi, type KeyApi, type ReauthGrant } from './keyApi';
import { createPrfSalt, enrollCreatedPasskey, enrollPasskeyUnlock, type PasskeyCredentials } from './passkeyUnlock';
import { loadE2eeSession } from './runtimeLoader';
import { randomKeyId } from './secretStorage';
import { protectHistory } from './setup';
import { clearSetupMarker } from './setupMarker';

const ENDED: RuntimeStatus[] = ['unavailable', 'integrity-failed', 'lost', 'stopped'];
const READY_TIMEOUT_MS = 30_000;

type SignupRuntime = Pick<CryptoRuntime, 'start' | 'getState' | 'subscribe' | 'use' | 'sessionKey'>;

export interface SignupProtectionDeps {
  loadRuntime: () => Promise<SignupRuntime>;
  api: Pick<KeyApi, 'send' | 'putAccountData' | 'createBackup' | 'getAccountData' | 'getBackup'>;
  reauth: (verifier: string) => Promise<ReauthGrant | void>;
  accessToken: () => string | null;
  credentials?: PasskeyCredentials;
  readyTimeoutMs?: number;
}

const browserDeps: SignupProtectionDeps = {
  loadRuntime: async () => (await loadE2eeSession()).runtime,
  api: keyApi,
  reauth: (verifier) => reauthWithRecoveryKey(verifier),
  accessToken: () => getAccessToken(),
};

export const whenRuntimeReady = (runtime: Pick<CryptoRuntime, 'getState' | 'subscribe'>, timeoutMs = READY_TIMEOUT_MS) => (
  new Promise<void>((resolve, reject) => {
    let unsubscribe = () => undefined as void;
    const settle = (error?: Error) => {
      clearTimeout(timer);
      unsubscribe();
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(() => settle(new RuntimeNotReady()), timeoutMs);
    const check = () => {
      const { status } = runtime.getState();
      if (status === 'ready') settle();
      else if (ENDED.includes(status)) settle(new RuntimeNotReady());
    };
    unsubscribe = runtime.subscribe(check);
    check();
  })
);

export const createSignupProtection = (deps: SignupProtectionDeps = browserDeps): SignupProtection => {
  let setup: Promise<SignupRuntime | null> = Promise.resolve(null);

  const run = async (key: Uint8Array<ArrayBuffer>) => {
    try {
      const token = deps.accessToken();
      const userId = getTokenSubject(token);
      const sessionId = getTokenSession(token);
      if (!userId || !sessionId) return null;
      const pendingKeyId = randomKeyId();
      await markSetupStarted(deps.api, userId, pendingKeyId);
      const verifier = await deriveRecoveryVerifier(key);
      const runtime = await deps.loadRuntime();
      runtime.start(sessionId);
      await whenRuntimeReady(runtime, deps.readyTimeoutMs);
      await protectHistory({ runtime, api: deps.api, reauth: () => deps.reauth(verifier) }, key, undefined, pendingKeyId);
      clearSetupMarker(userId);
      requestE2eeSetupRefresh();
      return runtime;
    } catch (error) {
      isOnboardingClosed(error);
      return null;
    } finally {
      key.fill(0);
    }
  };

  return {
    start(key) {
      setup = run(new Uint8Array(key));
      return setup.then((runtime) => runtime !== null);
    },
    passkeySalt: createPrfSalt,
    async addPasskey({ credentialId, salt, prfEnabled, output }: SignupPasskey) {
      try {
        const runtime = prfEnabled ? await setup : null;
        if (!runtime) return false;
        const passkeyDeps = { runtime, api: deps.api, credentials: deps.credentials };
        if (output) await enrollCreatedPasskey(passkeyDeps, credentialId, salt, output);
        else await enrollPasskeyUnlock(passkeyDeps, [credentialId]);
        return true;
      } catch {
        return false;
      } finally {
        output?.fill(0);
      }
    },
  };
};
