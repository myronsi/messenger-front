import { ShieldAlert } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';

export const ChannelSuspendedBanner = ({ className = '' }: { className?: string }) => {
  const t = useLanguage().translations.channelSettings.staff;
  return (
    <div role="status" data-testid="channel-suspended-banner"
      className={`flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive-soft px-3 py-2 text-sm text-destructive ${className}`}>
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span><span className="font-semibold">{t.suspendedTitle}</span> {t.suspended}</span>
    </div>
  );
};
