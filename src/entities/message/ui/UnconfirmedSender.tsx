import { useState, type PointerEvent } from 'react';
import { ShieldQuestion } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import type { Translations } from '@/shared/contexts/LanguageContext';
import { cn } from '@/shared/lib/utils';
import type { Message } from '../model/types';
import { useMessageEnvelope } from '../model/encryptedMessage';
import { REACTION_MSGTYPE } from '../model/encryptedReactions';

interface UnconfirmedSenderIconProps {
  label: string;
  hint: string;
  interactive?: boolean;
  className?: string;
}

export const UnconfirmedSenderIcon = ({ label, hint, interactive = true, className }: UnconfirmedSenderIconProps) => {
  const [open, setOpen] = useState(false);
  const icon = <ShieldQuestion size={12} aria-hidden="true" />;
  if (!interactive) return <span className={cn('inline-flex items-center', className)}>{icon}</span>;
  const hover = (next: boolean) => (event: PointerEvent) => {
    if (event.pointerType === 'mouse') setOpen(next);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" data-testid="encrypted-unconfirmed" aria-label={label}
          className={cn('inline-flex items-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current', className)}
          onPointerEnter={hover(true)} onPointerLeave={hover(false)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setOpen(true);
          }}>
          {icon}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" data-testid="encrypted-unconfirmed-hint" className="w-64 p-2.5 text-xs leading-snug"
        onOpenAutoFocus={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()}>
        {hint}
      </PopoverContent>
    </Popover>
  );
};

interface MessageUnconfirmedSenderProps {
  message: Message;
  translations: Translations;
  interactive?: boolean;
}

export const MessageUnconfirmedSender = ({ message, translations, interactive }: MessageUnconfirmedSenderProps) => {
  const state = useMessageEnvelope(message);
  if (state?.kind !== 'text' || state.confirmed || state.content?.msgtype === REACTION_MSGTYPE) return null;
  return <UnconfirmedSenderIcon label={translations.encryptedUnconfirmed} hint={translations.encryptedUnconfirmedHint} interactive={interactive} />;
};
