import { useId } from 'react';
import { Switch } from '@/shared/ui/switch';

export const SwitchRow = ({ label, hint, checked, disabled, onChange, testId }: {
  label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (next: boolean) => void; testId: string;
}) => {
  const id = useId();
  return (
    <div className="flex items-start gap-3 border-b border-border px-3 py-3 last:border-b-0">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-sm text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </label>
      <Switch id={id} data-testid={testId} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
};
