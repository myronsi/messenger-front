import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { apiClient, publicApiClient } from './client';
import { setAccessToken } from '@/shared/auth/session';
import type { components } from './generated/schema';
import { ApiProblem } from './problem';
import { readSessionLimit, SessionLimitReached } from './sessionLimit';

type RegistrationOptions = Parameters<typeof startRegistration>[0]['optionsJSON'];

export interface RegisteredPasskey {
  credentialId: string;
  prfEnabled: boolean;
  prfOutput: Uint8Array<ArrayBuffer> | null;
}

const withPrf = (options: RegistrationOptions, salt: Uint8Array<ArrayBuffer>) => ({
  ...options, extensions: { ...options.extensions, prf: { eval: { first: salt } } },
}) as unknown as RegistrationOptions;

const takePrfOutput = (first: BufferSource | undefined): Uint8Array<ArrayBuffer> | null => {
  if (!first) return null;
  const view = first instanceof ArrayBuffer
    ? new Uint8Array(first)
    : new Uint8Array(first.buffer as ArrayBuffer, first.byteOffset, first.byteLength);
  const copy = new Uint8Array(view);
  view.fill(0);
  return copy;
};

export const registerPasskey = async (body: components['schemas']['PasskeyRegistration'], prfSalt?: Uint8Array<ArrayBuffer>): Promise<RegisteredPasskey> => {
  const options = await apiClient.POST('/auth/passkeys/register/options', { body });
  if (options.error || !options.data) throw new ApiProblem(options.response.status, options.error, 'Unable to add a passkey. Check your password and authentication code.');
  const optionsJSON = options.data.public_key as unknown as RegistrationOptions;
  const credential = await startRegistration({ optionsJSON: prfSalt ? withPrf(optionsJSON, prfSalt) : optionsJSON });
  const { prf, ...extensions } = credential.clientExtensionResults as AuthenticationExtensionsClientOutputs;
  const prfOutput = takePrfOutput(prf?.results?.first);
  const result = await apiClient.POST('/auth/passkeys/register/verify', {
    body: { challenge_id: options.data.challenge_id, credential: { ...credential, clientExtensionResults: { ...extensions } } },
  });
  if (result.error) {
    prfOutput?.fill(0);
    throw new Error('The passkey could not be registered. Please try again.');
  }
  return { credentialId: credential.rawId, prfEnabled: prf?.enabled === true || prfOutput !== null, prfOutput };
};

export class PasskeyVerifyError extends Error {
  constructor() {
    super('Passkey sign-in failed. Please try again.');
    this.name = 'PasskeyVerifyError';
  }
}

export const signInWithPasskey = async (username = '', autofill = false, signal?: AbortSignal) => {
  const options = await publicApiClient.POST('/auth/passkeys/login/options', {
    body: username.trim() ? { username: username.trim().toLowerCase() } : {}, signal,
  });
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  if (options.error || !options.data) throw new Error('Passkey sign-in is unavailable. Use your password or try again.');
  const credential = await startAuthentication({
    optionsJSON: options.data.public_key as unknown as Parameters<typeof startAuthentication>[0]['optionsJSON'],
    useBrowserAutofill: autofill,
  });
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const result = await publicApiClient.POST('/auth/passkeys/login/verify', {
    body: { challenge_id: options.data.challenge_id, credential: { ...credential } }, signal,
  }).catch((failure: unknown) => {
    if (signal?.aborted) throw failure;
    throw new PasskeyVerifyError();
  });
  const limit = result.response.status === 409 ? readSessionLimit(result.error) : null;
  if (limit) throw new SessionLimitReached(limit);
  if (result.error || !result.data?.access_token) throw new PasskeyVerifyError();
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  return completeSignIn(result.data.access_token);
};

export const completeSignIn = async (accessToken: string) => {
  setAccessToken(accessToken);
  const me = await apiClient.GET('/me');
  if (!me.data) throw new Error('Signed in. Please reload to open your account.');
  return me.data.username;
};

export const confirmWithPasskey = async (publicKey: Record<string, unknown>) => {
  const credential = await startAuthentication({
    optionsJSON: publicKey as unknown as Parameters<typeof startAuthentication>[0]['optionsJSON'],
  });
  return { ...credential };
};

export type PasskeyInfo = components['schemas']['Passkey'];

export const listPasskeys = async (): Promise<PasskeyInfo[]> => {
  const result = await apiClient.GET('/auth/passkeys');
  if (result.error || !result.data) throw new ApiProblem(result.response.status, result.error);
  return result.data.items;
};

export const isPasskeyCancelled = (error: unknown) => error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'AbortError');
