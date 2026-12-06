import { useEffect, useState } from 'react';
import { peekEnvelope, type EnvelopeToRead } from '@/shared/lib/encryptedText';
import { frankedRequestOf, type FrankedRequest } from './frankedReport';

export type RequestFranking =
  | { state: 'plain' }
  | { state: 'checking' }
  | { state: 'verified'; franked: FrankedRequest }
  | { state: 'unverifiable' };

const PLAIN: RequestFranking = { state: 'plain' };
const CHECKING: RequestFranking = { state: 'checking' };

export const useRequestFranking = (read?: EnvelopeToRead): RequestFranking => {
  const [result, setResult] = useState<{ read: EnvelopeToRead; franking: RequestFranking } | null>(null);

  useEffect(() => {
    if (!read) return undefined;
    let live = true;
    void peekEnvelope(read).then((text) => {
      const franked = frankedRequestOf(text);
      if (live) setResult({ read, franking: franked ? { state: 'verified', franked } : { state: 'unverifiable' } });
    });
    return () => { live = false; };
  }, [read]);

  if (!read) return PLAIN;
  return result?.read === read ? result.franking : CHECKING;
};
