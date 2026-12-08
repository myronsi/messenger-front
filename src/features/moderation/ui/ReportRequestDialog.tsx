import { useState } from 'react';
import { Flag } from 'lucide-react';
import { ActionDialog } from '@/shared/ui/ActionDialog';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import { toast } from '@/shared/ui/sonner';
import type { ContentReportRequest } from '@/entities/message';
import { useReportRequestMutation, type ContentReportReason } from '../api/moderationApi';
import { refusedFranked, statusOf } from '../model/frankedReport';
import { useRequestFranking } from '../model/useRequestFranking';
import { ContentReportFields } from './ContentReportFields';

interface ReportRequestDialogProps {
  request: Extract<ContentReportRequest, { kind: 'request' }>;
  onClose: () => void;
}

export const ReportRequestDialog = ({ request, onClose }: ReportRequestDialogProps) => {
  const t = useLanguage().translations.moderation;
  const [reason, setReason] = useState<ContentReportReason | null>(null);
  const [note, setNote] = useState('');
  const [reject, setReject] = useState(true);
  const [refused, setRefused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, { isLoading: busy }] = useReportRequestMutation();
  const franking = useRequestFranking(request.read, request.commitment);
  const checking = franking.state === 'checking';
  const franked = franking.state === 'verified' && !refused ? franking.franked : undefined;
  const withoutText = refused || franking.state === 'unverifiable';
  const values = { name: request.name };
  const illegal = reason === 'illegal';
  const missingNote = illegal && !note.trim();

  const finish = (text: string) => {
    toast(text);
    onClose();
  };

  const submit = async () => {
    if (!reason || busy || checking) return;
    if (missingNote) {
      setError(t.noteRequired);
      return;
    }
    setError(null);
    try {
      await report({ requestId: request.requestId, reason, note: note.trim() || null, reject, ...(franked ? { franked } : {}) }).unwrap();
      finish(reject ? t.sentAndRejected : t.sent);
    } catch (caught) {
      const status = statusOf(caught);
      if (status === 409) finish(t.sent);
      else if (franked && refusedFranked(caught)) setRefused(true);
      else setError(status === 429 ? t.tooMany : status === 404 ? t.requestGone : status === 422 && illegal ? t.noteRequired : t.failed);
    }
  };

  const notice = checking ? [t.requestChecking] : withoutText ? [t.requestUnverifiable] : [];
  return (
    <ActionDialog
      icon={<Flag />}
      title={fillTemplate(t.reportRequestTitle, values)}
      points={[fillTemplate(t.reportRequestDescription, values), ...notice]}
      option={{ label: t.rejectToo, checked: reject, onChange: setReject }}
      confirmText={withoutText ? t.reportWithoutText : t.submit}
      cancelText={t.cancel}
      busy={busy}
      confirmDisabled={!reason || missingNote || checking}
      error={error}
      onCancel={onClose}
      onConfirm={() => void submit()}
    >
      <ContentReportFields reason={reason} note={note} invalidNote={!!error && missingNote}
        onReason={(key) => { setReason(key); setError(null); }} onNote={(value) => { setNote(value); setError(null); }} />
    </ActionDialog>
  );
};
