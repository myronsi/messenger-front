import { useEffect, useState } from 'react';
import type { User } from '@/entities/user';

export type SetupCheck = (userIds: readonly string[]) => Promise<string[]>;

export const useInvitationHint = (encrypted: boolean, users: readonly User[], check?: SetupCheck) => {
  const key = users.map((user) => String(user.id)).join(',');
  const [result, setResult] = useState<{ key: string; missing: boolean } | null>(null);

  useEffect(() => {
    if (!encrypted || !check || !key) return undefined;
    let active = true;
    check(key.split(',')).then(
      (missing) => { if (active) setResult({ key, missing: missing.length > 0 }); },
      () => { if (active) setResult({ key, missing: true }); },
    );
    return () => { active = false; };
  }, [check, encrypted, key]);

  if (!encrypted || !key) return false;
  if (!check) return true;
  return result?.missing ?? false;
};
