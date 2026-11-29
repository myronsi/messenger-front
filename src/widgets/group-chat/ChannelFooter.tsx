import React, { useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import type { EntityId } from '@/shared/api/entityId';
import { useChatMute } from '@/features/chat-mute';
import { useLanguage } from '@/shared/contexts/LanguageContext';

const ChannelFooter: React.FC<{ chatId: EntityId }> = ({ chatId }) => {
  const { translations } = useLanguage();
  const t = translations.channels;
  const { mute, busy, setMute } = useChatMute(chatId);
  const [failed, setFailed] = useState(false);
  const toggle = async () => {
    setFailed(false);
    try {
      await setMute(mute ? 'off' : 'forever');
    } catch {
      setFailed(true);
    }
  };
  return (
    <div data-testid="channel-footer" className="pointer-events-auto px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2 md:px-0">
      <div className="mx-auto w-full md:w-2/3">
        <button type="button" disabled={busy} onClick={() => void toggle()} title={failed ? translations.muteChatFailed : undefined}
          className={`motion-press flex h-12 w-full items-center justify-center gap-2 rounded-full border border-border bg-card text-sm font-semibold shadow-sm transition-colors hover:bg-accent disabled:opacity-60 ${
            failed ? 'text-destructive' : 'text-primary'}`}>
          {mute ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
          {mute ? t.unmute : t.mute}
        </button>
      </div>
    </div>
  );
};

export default ChannelFooter;
