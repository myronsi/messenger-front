import { useState } from 'react';
import { Flag } from 'lucide-react';
import { ActionDialog } from '@/shared/ui/ActionDialog';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import { toast } from '@/shared/ui/sonner';
import type { ContentReportRequest } from '@/entities/message';
import { useReportGroupMutation, useReportMessageMutation, type ContentReportReason } from '../api/moderationApi';
import { refusedFranked, statusOf } from '../model/frankedReport';
import { ContentReportFields } from './ContentReportFields';

interface ReportContentDialogProps {
  request: Exclude<ContentReportRequest, { kind: 'request' }>;
  onClose: () => void;
}

export const ReportContentDialog = ({ request, onClose }: ReportContentDialogProps) => {
  const t = useLanguage().translations.moderation;
  const [reason, setReason] = useState<ContentReportReason | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const [reportMessage, messageState] = useReportMessageMutation();
  const [reportGroup, groupState] = useReportGroupMutation();
  const busy = messageState.isLoading || groupState.isLoading;
  const values = { name: request.name };
  const illegal = reason === 'illegal';
  const missingNote = illegal && !note.trim();
  const withoutText = request.kind === 'message' && (!!request.unverifiable || refused);
  const title = fillTemplate(request.kind === 'message' ? t.reportMessageTitle : t.reportGroupTitle, values);

  const submit = async () => {
    if (!reason || busy) return;
    if (missingNote) {
      setError(t.noteRequired);
      return;
    }
    setError(null);
    const body = { reason, note: note.trim() || null };
    try {
      if (request.kind === 'message') {
        await reportMessage({ chatId: request.chatId, messageId: request.messageId, ...(withoutText ? {} : { franked: request.franked }), ...body }).unwrap();
      }
      else await reportGroup({ chatId: request.chatId, ...body }).unwrap();
      toast(t.sent);
      onClose();
    } catch (caught) {
      const status = statusOf(caught);
      if (!withoutText && refusedFranked(caught)) setRefused(true);
      else setError(status === 429 ? t.tooMany : status === 422 && illegal ? t.noteRequired : t.failed);
    }
  };

  return (
    <ActionDialog
      icon={<Flag />}
      title={title}
      points={[fillTemplate(request.kind === 'message' ? t.reportMessageDescription : t.reportGroupDescription, values), ...(withoutText ? [t.messageUnverifiable] : [])]}
      confirmText={withoutText ? t.reportWithoutText : t.submit}
      cancelText={t.cancel}
      busy={busy}
      confirmDisabled={!reason || missingNote}
      error={error}
      onCancel={onClose}
      onConfirm={() => void submit()}
    >
      <ContentReportFields reason={reason} note={note} invalidNote={!!error && missingNote}
        onReason={(key) => { setReason(key); setError(null); }} onNote={(value) => { setNote(value); setError(null); }} />
    </ActionDialog>
  );
};
