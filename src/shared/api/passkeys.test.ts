import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startRegistration } from '@simplewebauthn/browser';
import { apiClient } from './client';
import { registerPasskey } from './passkeys';

vi.mock('@simplewebauthn/browser', () => ({ startRegistration: vi.fn(), startAuthentication: vi.fn() }));
vi.mock('./client', () => ({ apiClient: { POST: vi.fn() }, publicApiClient: { POST: vi.fn() } }));

const publicKey = { challenge: 'Y2hhbGxlbmdl', user: { id: 'dXNlcg', name: 'maya', displayName: 'maya' }, extensions: { credProps: true } };

const created = (extensions: Record<string, unknown>) => ({
  id: 'cred-1', rawId: 'cred-1', type: 'public-key', response: { clientDataJSON: 'e30', attestationObject: 'o2M' }, clientExtensionResults: extensions,
});

beforeEach(() => {
  vi.mocked(apiClient.POST).mockReset().mockImplementation((async (path: string) => (path === '/auth/passkeys/register/options'
    ? { data: { challenge_id: 'challenge-1', public_key: publicKey }, response: new Response() }
    : { data: {}, response: new Response() })) as never);
  vi.mocked(startRegistration).mockReset();
});

describe('registerPasskey', () => {
  it('asks for a PRF result in the creation ceremony and never sends it to the server', async () => {
    const first = new Uint8Array(32).fill(9);
    vi.mocked(startRegistration).mockResolvedValue(created({ credProps: { rk: true }, prf: { enabled: true, results: { first: first.buffer } } }) as never);
    const salt = new Uint8Array(32).fill(4);

    const added = await registerPasskey({ name: 'Laptop', password: 'pw' }, salt);

    const options = vi.mocked(startRegistration).mock.calls[0][0].optionsJSON as unknown as { extensions: Record<string, unknown> };
    expect(options.extensions).toEqual({ credProps: true, prf: { eval: { first: salt } } });
    expect(added).toEqual({ credentialId: 'cred-1', prfEnabled: true, prfOutput: new Uint8Array(32).fill(9) });
    expect(first.every((byte) => byte === 0)).toBe(true);
    const verify = vi.mocked(apiClient.POST).mock.calls[1] as unknown as [string, { body: { credential: { clientExtensionResults: object } } }];
    expect(verify[0]).toBe('/auth/passkeys/register/verify');
    expect(verify[1].body.credential.clientExtensionResults).toEqual({ credProps: { rk: true } });
  });

  it('reports a passkey that can do PRF but gave no result yet', async () => {
    vi.mocked(startRegistration).mockResolvedValue(created({ prf: { enabled: true } }) as never);
    await expect(registerPasskey({ name: 'Laptop', password: 'pw' }, new Uint8Array(32)))
      .resolves.toEqual({ credentialId: 'cred-1', prfEnabled: true, prfOutput: null });
  });

  it('leaves the options alone without a salt', async () => {
    vi.mocked(startRegistration).mockResolvedValue(created({}) as never);
    await expect(registerPasskey({ name: 'Laptop', password: 'pw' })).resolves.toEqual({ credentialId: 'cred-1', prfEnabled: false, prfOutput: null });
    expect(vi.mocked(startRegistration).mock.calls[0][0].optionsJSON).toEqual(publicKey);
  });
});
