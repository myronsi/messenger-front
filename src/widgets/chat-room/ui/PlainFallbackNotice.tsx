import { ShieldAlert } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { Button } from '@/shared/ui/button';
import { dismissPlainFallback, usePlainFallback } from '../model/plainFallback';

export const PlainFallbackNotice = ({ username, chatName }: { username: string; chatName: string }) => {
  const { translations } = useLanguage();
  if (!usePlainFallback(username, chatName)) return null;
  return (
    <div role="status" data-testid="plain-fallback-notice"
      className="mx-3 my-2 flex flex-col gap-2 rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 text-sm">
      <p className="flex items-start gap-2"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        {translations.firstMessageNotEncrypted}</p>
      <div className="flex justify-end">
        <Button size="sm" variant="outline" onClick={() => dismissPlainFallback(username, chatName)}>{translations.firstMessageNotEncryptedOk}</Button>
      </div>
    </div>
  );
};
