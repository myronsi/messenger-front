import { problemCode, problemStatus } from '@/shared/api/problem';
import { deriveRecoveryVerifier } from '@/shared/auth/deviceRecoveryKey';
import { isOnboardingClosed } from '@/shared/lib/e2eeOnboarding';
import { isTwoFactorCancelled } from '@/shared/ui/useTwoFactorConfirm';
import { reauthWithRecoveryKey, replaceWithDeviceRecoveryKey } from './accountApi';
import { markSetupStarted, untilLeft } from './interruptedSetup';
import { keyApi } from './keyApi';
import { isSetupRunning, isStrongFactorTooNew, protectHistory, ReauthAfterRecovery, type SetupDeps, type SetupStep } from './setup';
import { clearSetupMarker } from './setupMarker';

type Key = Uint8Array<ArrayBuffer>;
type Confirm = <T>(run: (code?: string) => Promise<T>) => Promise<T>;

export type SetupFailure = 'cancelled' | 'password-needed' | 'wrong-password' | 'after-recovery' | 'strong-factor-too-new' | 'paused' | 'failed';
export type SetupResult = { ok: true } | { ok: false; failure: SetupFailure; registered: boolean };

export interface ProtectionSetup {
  runtime: SetupDeps['runtime'];
  userId: string | null;
  confirm: Confirm;
  pendingKeyId: string;
  onStep: (step: SetupStep) => void;
  onRecoveryKeyChanged?: () => void;
  signal?: AbortSignal;
}

const isWrongPassword = (error: unknown) => ['invalid_credentials', 'invalid_password'].includes(problemCode(error) ?? '');
const isAfterRecovery = (error: unknown) => problemStatus(error) === 409 && problemCode(error) === 'conflict';
const isRefused = (error: unknown) => { const status = problemStatus(error) ?? 0; return status >= 400 && status < 500; };

const replaceFailure = (error: unknown, password: string | undefined): SetupFailure => {
  if (isTwoFactorCancelled(error)) return 'cancelled';
  if (isAfterRecovery(error)) return 'after-recovery';
  if (!password && isRefused(error)) return 'password-needed';
  return isWrongPassword(error) ? 'wrong-password' : 'failed';
};

const protectFailure = (error: unknown): SetupFailure => {
  if (isOnboardingClosed(error)) return 'paused';
  if (isStrongFactorTooNew(error)) return 'strong-factor-too-new';
  return error instanceof ReauthAfterRecovery ? 'after-recovery' : 'failed';
};

export const runProtectionSetup = async (setup: ProtectionSetup, key: Key, registered: boolean, password?: string): Promise<SetupResult> => {
  const { runtime, userId, confirm, pendingKeyId, signal } = setup;
  if (isSetupRunning(runtime)) return { ok: false, failure: 'failed', registered };
  const verifier = await deriveRecoveryVerifier(key);
  if (!registered) {
    try {
      if (userId) await markSetupStarted(keyApi, userId, pendingKeyId);
      await confirm((code) => replaceWithDeviceRecoveryKey({ password, code }, verifier));
      setup.onRecoveryKeyChanged?.();
    } catch (error) {
      if (userId && (isTwoFactorCancelled(error) || isRefused(error))) clearSetupMarker(userId);
      return { ok: false, failure: replaceFailure(error, password), registered: false };
    }
  }
  try {
    await protectHistory({
      runtime, api: keyApi, reauth: () => untilLeft(confirm((code) => reauthWithRecoveryKey(verifier, code)), signal),
    }, key, setup.onStep, pendingKeyId);
    if (userId) clearSetupMarker(userId);
    return { ok: true };
  } catch (error) {
    return { ok: false, failure: protectFailure(error), registered: true };
  }
};
