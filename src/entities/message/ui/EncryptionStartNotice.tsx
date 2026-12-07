import { Lock } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { helpTopicUrl } from '@/shared/lib/helpSite';

export const EncryptionStartNotice = () => {
  const { translations } = useLanguage();
  return (
    <div data-testid="system-message" data-encryption-line="start" className="motion-message flex justify-center px-4">
      <p className="max-w-[85%] rounded-2xl bg-accent/80 px-3 py-1 text-center text-xs text-accent-foreground">
        <Lock aria-hidden="true" className="mr-1 inline size-3 align-[-0.125em]" />
        {translations.encryptionStart}{' '}
        <a href={helpTopicUrl('encryption')} target="_blank" rel="noopener noreferrer"
          className="rounded-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
          {translations.encryptionLearnMore}
        </a>
      </p>
    </div>
  );
};
