import { apiClient } from '@/shared/api/client';
import { ApiProblem } from '@/shared/api/problem';
import { keyApi } from './keyApi';

export interface PasswordProof {
  password?: string;
  code?: string;
}

const failed = (result: { error?: unknown; response: Response }) => new ApiProblem(result.response.status, result.error);

export const replaceWithDeviceRecoveryKey = async ({ password, code }: PasswordProof, verifier: string) => {
  const result = await apiClient.POST('/me/recovery-key', {
    body: { ...(password ? { password } : {}), recovery_verifier: verifier, ...(code ? { code } : {}) },
  });
  if (!result.response.ok) throw failed(result);
};

export const reauthWithRecoveryKey = async (verifier: string, code?: string) => {
  await keyApi.reauth({ recovery_verifier: verifier, ...(code ? { code } : {}) });
};
