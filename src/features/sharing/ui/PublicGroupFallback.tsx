import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { Button } from '@/shared/ui/button';
import { isChannelMode } from '@/entities/chat';
import { PUBLIC_NAME } from '@/shared/lib/returnPath';
import { useGetPublicGroupQuery, type GroupPreview } from '@/entities/group';
import { useJoinGroup } from '../model/useJoinGroup';
import { ChannelPreview } from './ChannelPreview';
import { GroupJoinCard } from './GroupJoinCard';

interface PublicGroupFallbackProps {
  name: string;
  fallback: ReactNode;
  onDone?: () => void;
  frame?: (card: ReactNode) => ReactNode;
}

const PublicGroupView = ({ preview, name, onDone }: { preview: GroupPreview; name: string; onDone?: () => void }) => {
  const join = useJoinGroup(preview, { name, onDone });
  const reads = isChannelMode(preview.group.group_mode) && !preview.chat_id;
  const p = useLanguage().translations.channelSettings.preview;
  return (
    <div className="h-full overflow-y-auto px-4 pt-16">
      <GroupJoinCard preview={preview} name={name} onDone={onDone} join={join} />
      {reads && <ChannelPreview preview={preview} name={name} />}
      {reads ? (
        <div className="sticky bottom-0 -mx-4 mt-4 border-t border-border bg-background/95 px-4 py-3 backdrop-blur-sm">
          <Button type="button" data-testid="channel-preview-subscribe" className="w-full" disabled={join.isLoading || join.blocked}
            onClick={() => void join.submit()}>
            {join.isLoading && <Loader2 className="h-4 w-4 animate-spin" />}{join.isLoading ? p.subscribing : p.subscribe}
          </Button>
        </div>
      ) : <div className="h-6" />}
    </div>
  );
};

export const PublicGroupFallback = ({ name, fallback, onDone, frame = (card) => card }: PublicGroupFallbackProps) => {
  const valid = PUBLIC_NAME.test(name);
  const { data, isLoading } = useGetPublicGroupQuery(name, { skip: !valid });
  if (!data) return <>{isLoading ? null : fallback}</>;
  return <>{frame(<PublicGroupView preview={data} name={name} onDone={onDone} />)}</>;
};
