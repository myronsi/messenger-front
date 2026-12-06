import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dropSignInPrf, HISTORY_UNLOCK_PRF_SALT, takeSignInPrf } from '@/shared/auth/historyUnlockPrf';
import { PasskeyVerifyError, signInWithPasskey } from './passkeys';
import { SessionLimitReached } from './sessionLimit';

const mocks = vi.hoisted(() => ({ start: vi.fn(), post: vi.fn(), get: vi.fn(), e2ee: { value: true } }));

vi.mock('@simplewebauthn/browser', () => ({ startAuthentication: mocks.start, startRegistration: vi.fn() }));
vi.mock('./client', () => ({ publicApiClient: { POST: mocks.post }, apiClient: { GET: mocks.get, POST: vi.fn() } }));
vi.mock('@/shared/lib/e2eeFlag', () => ({ isE2eeEnabled: () => mocks.e2ee.value }));
vi.mock('@/shared/auth/session', () => ({ setAccessToken: vi.fn() }));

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

describe('passkey sign-in with the history-unlock PRF', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dropSignInPrf();
    mocks.e2ee.value = true;
    mocks.get.mockResolvedValue({ data: { username: 'mai' } });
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
