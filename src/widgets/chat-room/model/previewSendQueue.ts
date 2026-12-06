import type { CreateChatResponse } from '@/entities/chat';

export interface PreviewChatHandle {
  created: Promise<CreateChatResponse>;
  first: boolean;
}

interface PreviewSendQueueOptions {
  create: () => Promise<CreateChatResponse>;
  onBusyChange: (busy: boolean) => void;
  onDrained: (response: CreateChatResponse | null) => void;
}

export const createPreviewSendQueue = ({ create, onBusyChange, onDrained }: PreviewSendQueueOptions) => {
  let creation: Promise<CreateChatResponse> | null = null;
  let chain: Promise<void> = Promise.resolve();
  let queued = 0;

  const ensureChat = (): PreviewChatHandle => {
    if (creation) return { created: creation, first: false };
    const started = create();
    creation = started;
    started.catch(() => { if (creation === started) creation = null; });
    return { created: started, first: true };
  };

  const enqueue = (task: (chat: typeof ensureChat) => Promise<void>) => {
    queued += 1;
    if (queued === 1) onBusyChange(true);
    const run = chain.then(() => task(ensureChat));
    chain = run.catch(() => undefined);
    return run.finally(async () => {
      queued -= 1;
      if (queued) return;
      onBusyChange(false);
      const response = creation ? await creation.catch(() => null) : null;
      if (!queued) onDrained(response);
    });
  };

  return { enqueue };
};
