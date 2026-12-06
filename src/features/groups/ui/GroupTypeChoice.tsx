import React from 'react';
import { Lock, Users } from 'lucide-react';
import { cn } from '@/shared/lib/utils';

interface GroupTypeText {
  groupType: string;
  encryptedType: string;
  encryptedHint: string;
  inviteHint: string;
  largeType: string;
  largeHint: string;
  setupFirst: string;
}

interface GroupTypeChoiceProps {
  text: GroupTypeText;
  encrypted: boolean;
  canEncrypt: boolean;
  checking: boolean;
  invited: boolean;
  onChange: (encrypted: boolean) => void;
}

const optionClass = (active: boolean, disabled = false) => cn(
  'flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition-colors',
  active ? 'border-primary bg-primary/10' : 'border-input hover:bg-accent',
  disabled && 'cursor-not-allowed opacity-60 hover:bg-transparent',
);

const GroupTypeChoice: React.FC<GroupTypeChoiceProps> = ({ text, encrypted, canEncrypt, checking, invited, onChange }) => (
  <fieldset data-testid="group-type" className="space-y-2">
    <legend className="mb-2 block text-sm font-semibold text-muted-foreground">{text.groupType}</legend>
    <label className={optionClass(encrypted, !canEncrypt)}>
      <input type="radio" name="group-type" className="mt-1 accent-primary" checked={encrypted} disabled={!canEncrypt}
        onChange={() => onChange(true)} />
      <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0">
        <span className="block text-sm font-medium">{text.encryptedType}</span>
        <span className="block text-xs text-muted-foreground">{canEncrypt || checking ? text.encryptedHint : text.setupFirst}</span>
      </span>
    </label>
    <label className={optionClass(!encrypted)}>
      <input type="radio" name="group-type" className="mt-1 accent-primary" checked={!encrypted} onChange={() => onChange(false)} />
      <Users className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0">
        <span className="block text-sm font-medium">{text.largeType}</span>
        <span className="block text-xs text-muted-foreground">{text.largeHint}</span>
      </span>
    </label>
    {invited && <p data-testid="group-invite-hint" className="text-xs text-muted-foreground">{text.inviteHint}</p>}
  </fieldset>
);

export default GroupTypeChoice;
