import { useLanguage } from '@/shared/contexts/LanguageContext';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import type { ContentReportReason } from '../api/moderationApi';
import { CONTENT_REPORT_REASONS, MAX_CONTENT_REPORT_NOTE } from '../model/accountStatus';
import { GuidelinesHint } from './GuidelinesHint';
import { ReasonChips } from './ReasonChips';

interface ContentReportFieldsProps {
  reason: ContentReportReason | null;
  note: string;
  invalidNote: boolean;
  onReason: (reason: ContentReportReason) => void;
  onNote: (note: string) => void;
}

export const ContentReportFields = ({ reason, note, invalidNote, onReason, onNote }: ContentReportFieldsProps) => {
  const t = useLanguage().translations.moderation;
  const illegal = reason === 'illegal';
  return (
    <>
      <GuidelinesHint className="-mt-2 mb-4" />
      <ReasonChips name="content-report-reason" legend={t.reasonLabel} reasons={CONTENT_REPORT_REASONS} labels={t.contentReasons}
        value={reason} onChange={onReason} />
      <label className="mb-1 block text-sm text-muted-foreground" htmlFor="content-report-note">{illegal ? t.illegalNoteLabel : t.noteLabel}</label>
      <textarea id="content-report-note" value={note} maxLength={MAX_CONTENT_REPORT_NOTE} rows={illegal ? 5 : 3}
        placeholder={illegal ? t.illegalNotePlaceholder : t.notePlaceholder} required={illegal} aria-invalid={invalidNote}
        onChange={(event) => onNote(event.target.value.slice(0, MAX_CONTENT_REPORT_NOTE))}
        className="w-full resize-none rounded-md border border-border bg-background px-3 py-2 text-sm" />
      <p className="mb-3 text-right text-xs text-muted-foreground">{fillTemplate(t.contentNoteCounter, { count: String(note.length) })}</p>
      {illegal && <p className="mb-4 text-xs text-muted-foreground">{t.illegalHint}</p>}
    </>
  );
};
