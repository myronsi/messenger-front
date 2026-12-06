import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dropSignInPrf, HISTORY_UNLOCK_PRF_SALT, takeSignInPrf } from '@/shared/auth/historyUnlockPrf';
import { PasskeyVerifyError, registerPasskey, signInWithPasskey } from './passkeys';
import { SessionLimitReached } from './sessionLimit';

const mocks = vi.hoisted(() => ({
  start: vi.fn(), register: vi.fn(), post: vi.fn(), apiPost: vi.fn(), get: vi.fn(), e2ee: { value: true },
}));

vi.mock('@simplewebauthn/browser', () => ({ startAuthentication: mocks.start, startRegistration: mocks.register }));
vi.mock('./client', () => ({ publicApiClient: { POST: mocks.post }, apiClient: { GET: mocks.get, POST: mocks.apiPost } }));
vi.mock('@/shared/lib/e2eeFlag', () => ({ isE2eeEnabled: () => mocks.e2ee.value }));
vi.mock('@/shared/auth/session', () => ({ setAccessToken: vi.fn() }));

describe('registerPasskey', () => {
  const publicKey = { challenge: 'Y2hhbGxlbmdl', user: { id: 'dXNlcg', name: 'maya', displayName: 'maya' }, extensions: { credProps: true } };

  const created = (extensions: Record<string, unknown>) => ({
    id: 'cred-1', rawId: 'cred-1', type: 'public-key', response: { clientDataJSON: 'e30', attestationObject: 'o2M' }, clientExtensionResults: extensions,
  });

  beforeEach(() => {
    mocks.apiPost.mockReset().mockImplementation(async (path: string) => (path === '/auth/passkeys/register/options'
      ? { data: { challenge_id: 'challenge-1', public_key: publicKey }, response: new Response() }
      : { data: {}, response: new Response() }));
    mocks.register.mockReset();
  });

  it('asks for a PRF result in the creation ceremony and never sends it to the server', async () => {
    const first = new Uint8Array(32).fill(9);
    mocks.register.mockResolvedValue(created({ credProps: { rk: true }, prf: { enabled: true, results: { first: first.buffer } } }));
    const salt = new Uint8Array(32).fill(4);

    const added = await registerPasskey({ name: 'Laptop', password: 'pw' }, salt);

    const options = mocks.register.mock.calls[0][0].optionsJSON as { extensions: Record<string, unknown> };
    expect(options.extensions).toEqual({ credProps: true, prf: { eval: { first: salt } } });
    expect(added).toEqual({ credentialId: 'cred-1', prfEnabled: true, prfOutput: new Uint8Array(32).fill(9) });
    expect(first.every((byte) => byte === 0)).toBe(true);
    const verify = mocks.apiPost.mock.calls[1] as [string, { body: { credential: { clientExtensionResults: object } } }];
    expect(verify[0]).toBe('/auth/passkeys/register/verify');
    expect(verify[1].body.credential.clientExtensionResults).toEqual({ credProps: { rk: true } });
  });

  it('reports a passkey that can do PRF but gave no result yet', async () => {
    mocks.register.mockResolvedValue(created({ prf: { enabled: true } }));
    await expect(registerPasskey({ name: 'Laptop', password: 'pw' }, new Uint8Array(32)))
      .resolves.toEqual({ credentialId: 'cred-1', prfEnabled: true, prfOutput: null });
  });

  it('leaves the options alone without a salt', async () => {
    mocks.register.mockResolvedValue(created({}));
    await expect(registerPasskey({ name: 'Laptop', password: 'pw' })).resolves.toEqual({ credentialId: 'cred-1', prfEnabled: false, prfOutput: null });
    expect(mocks.register.mock.calls[0][0].optionsJSON).toEqual(publicKey);
  });
});

describe('passkey sign-in with the history-unlock PRF', () => {
  const OUTPUT = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
  const CREDENTIAL_ID = 'BwcHAQID';
  const options = { data: { challenge_id: 'c1', public_key: { challenge: 'Y2hhbGxlbmdl', rpId: 'messenger.test', extensions: { appid: 'x' } } }, response: { status: 200 } };
  const verified = { data: { access_token: 'token' }, response: { status: 200 } };
  const refused = { error: { code: 'invalid_credentials' }, response: { status: 401 } };
  const limited = { error: { code: 'session_limit_reached', pending_login: 'p1', sessions: [] }, response: { status: 409 } };

  const assertion = (first?: ArrayBuffer) => ({
    id: CREDENTIAL_ID, rawId: CREDENTIAL_ID, type: 'public-key', authenticatorAttachment: 'platform',
    response: { authenticatorData: 'YQ', clientDataJSON: 'Yg', signature: 'Yw' },
    clientExtensionResults: first ? { prf: { results: { first } }, credProps: { rk: true } } : { credProps: { rk: true } },
  });

  const answerVerify = (answer: object) => mocks.post.mockImplementation(async (path: string) => (path.endsWith('/options') ? options : answer));

  beforeEach(() => {
    mocks.start.mockReset();
    mocks.post.mockReset();
    mocks.get.mockReset().mockResolvedValue({ data: { username: 'mai' } });
    dropSignInPrf();
    mocks.e2ee.value = true;
    answerVerify(verified);
  });

  it('asks for the PRF in the same ceremony, keeps the result away from the server and holds it for the unlock', async () => {
    const first = new Uint8Array(OUTPUT).buffer;
    mocks.start.mockResolvedValue(assertion(first));

    await expect(signInWithPasskey('Mai')).resolves.toBe('mai');

    const asked = mocks.start.mock.calls[0][0].optionsJSON;
    expect(asked.extensions.appid).toBe('x');
    expect([...asked.extensions.prf.eval.first]).toEqual([...HISTORY_UNLOCK_PRF_SALT]);
    const body = mocks.post.mock.calls[1][1].body;
    expect(body.credential.clientExtensionResults).toEqual({ credProps: { rk: true } });
    expect(JSON.stringify(body)).not.toContain('prf');
    expect(new Uint8Array(first).every((byte) => byte === 0)).toBe(true);
    const held = takeSignInPrf();
    expect(held?.credentialId).toBe(CREDENTIAL_ID);
    expect([...held!.output]).toEqual([...OUTPUT]);
  });

  it('keeps the result through the session limit step', async () => {
    mocks.start.mockResolvedValue(assertion(new Uint8Array(OUTPUT).buffer));
    answerVerify(limited);
    await expect(signInWithPasskey()).rejects.toBeInstanceOf(SessionLimitReached);
    expect(takeSignInPrf()?.credentialId).toBe(CREDENTIAL_ID);
  });

  it('wipes the result when the server refuses the sign-in', async () => {
    mocks.start.mockResolvedValue(assertion(new Uint8Array(OUTPUT).buffer));
    answerVerify(refused);
    await expect(signInWithPasskey()).rejects.toBeInstanceOf(PasskeyVerifyError);
    expect(takeSignInPrf()).toBeNull();
  });

  it('signs in as before with a passkey without PRF, and asks for none while encryption is off', async () => {
    mocks.start.mockResolvedValue(assertion());
    await expect(signInWithPasskey('', true)).resolves.toBe('mai');
    expect(takeSignInPrf()).toBeNull();

    mocks.e2ee.value = false;
    await signInWithPasskey();
    expect(mocks.start.mock.calls[1][0].optionsJSON.extensions).toEqual({ appid: 'x' });
    expect(mocks.start.mock.calls[0][0].useBrowserAutofill).toBe(true);
  });
});
