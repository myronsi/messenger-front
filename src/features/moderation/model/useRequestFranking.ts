import { useEffect, useState } from 'react';
import { peekEnvelope, type EnvelopeToRead } from '@/shared/lib/encryptedText';
import { stripBase64Padding } from '@/shared/auth/deviceRecoveryKey';
import { frankedRequestOf, type FrankedRequest } from './frankedReport';

export type RequestFranking =
  | { state: 'plain' }
  | { state: 'checking' }
  | { state: 'verified'; franked: FrankedRequest }
  | { state: 'unverifiable' };

const PLAIN: RequestFranking = { state: 'plain' };
const CHECKING: RequestFranking = { state: 'checking' };

const sameCommitment = (a: string | undefined, b: string | undefined) => !!a && !!b && stripBase64Padding(a) === stripBase64Padding(b);

export const useRequestFranking = (read?: EnvelopeToRead, commitment?: string): RequestFranking => {
  const [result, setResult] = useState<{ read: EnvelopeToRead; franking: RequestFranking } | null>(null);

  useEffect(() => {
    if (!read) return undefined;
    let live = true;
    void peekEnvelope(read).then((text) => {
      const franked = frankedRequestOf(text);
      const opens = !!franked && text.kind === 'text' && sameCommitment(text.frankingCommitment, commitment);
      if (live) setResult({ read, franking: franked && opens ? { state: 'verified', franked } : { state: 'unverifiable' } });
    });
    return () => { live = false; };
  }, [read, commitment]);

  if (!read) return PLAIN;
  return result?.read === read ? result.franking : CHECKING;
};
