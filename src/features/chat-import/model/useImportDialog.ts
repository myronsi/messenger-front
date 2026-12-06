import { useCallback, useEffect, useRef, useState } from 'react';
import type { EntityId } from '@/shared/api/entityId';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { EncryptionUnavailable, setKeyRotation } from '@/shared/lib/encryptedText';
import { fillTemplate } from '@/shared/lib/fillTemplate';
import { IMPORT_SOURCE_NAMES, rememberImportNames } from '@/entities/message';
import { importCalls } from '../api/importApi';
import type { ChatImport, SenderAssignment } from '../api/importTypes';
import { errorStatus, limitErrorText, parseErrorText, startErrorText } from './importErrors';
import { ImportLockedError, useLeaveWarning, useWakeLock, withImportLock } from './importGuards';
import { createImportReader, type ImportReader } from './importReader';
import { startRequest, type ImportTarget } from './importRequest';
import { sealingMembers } from './importSealing';
import { noticeText } from './noticeText';
import { createSealedKeys, sealedChat, sealedStartRequest, type Sealing } from './sealedImport';
import { fileKeyOf } from './resumeStore';
import { setActiveImport } from './activeImport';
import { ImportRunError, runImport, type ImportProgress } from './runImport';
import { suggestAssignments, type ImportMember } from './senderSuggestions';
import type { DateOrder, ParsedChat } from './types';
import { useImportResume } from './useImportResume';

export type ImportStep = 'file' | 'preview' | 'senders' | 'progress' | 'done';

export interface ImportDialogOptions {
  open: boolean;
  chatId?: EntityId;
  meId: EntityId;
  onDone?: (result: ChatImport) => void;
}

export const useImportDialog = ({ open, chatId, meId, onDone }: ImportDialogOptions) => {
  const { translations } = useLanguage();
  const t = translations.chatImport;
  const readerRef = useRef<ImportReader | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef<{ importId: EntityId; uploaded: Record<string, EntityId>; sealing?: Sealing } | null>(null);
  const [step, setStep] = useState<ImportStep>('file');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [chat, setChat] = useState<ParsedChat | null>(null);
  const [target, setTarget] = useState<ImportTarget | null>(chatId === undefined ? null : { kind: 'chat', chatId });
  const [assignments, setAssignments] = useState<Record<string, SenderAssignment>>({});
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [result, setResult] = useState<ChatImport | null>(null);
  const resume = useImportResume(open, chatId);

  const running = step === 'progress' && !result && !error;
  useLeaveWarning(running);
  useWakeLock(running);

  const guarded = useCallback(async (run: () => Promise<void>) => {
    try {
      await withImportLock(run);
    } catch (caught) {
      if (!(caught instanceof ImportLockedError)) throw caught;
      setBusy(false);
      setError(t.errors.otherTab);
    }
  }, [t.errors.otherTab]);

  const reader = useCallback(() => {
    readerRef.current ??= createImportReader();
    return readerRef.current;
  }, []);

  useEffect(() => () => {
    abortRef.current?.abort();
    readerRef.current?.close();
    readerRef.current = null;
  }, []);

  const execute = useCallback(async (parsed: ParsedChat, importId: EntityId, fromIndex: number, uploaded: Record<string, EntityId>, record: {
    chatId: EntityId; fileKey: string; sealing?: Sealing;
  }) => {
    abortRef.current = new AbortController();
    const { sealing } = record;
    runRef.current = { importId, uploaded, sealing };
    setStep('progress');
    setError(null);
    const names = parsed.senders.map((sender) => sender.name).join(', ');
    const plan = sealing ? sealedChat(parsed, sealing.keys, fillTemplate(t.encryptedHeader, { source: IMPORT_SOURCE_NAMES[parsed.source], names })) : parsed;
    const base = { importId, chatId: record.chatId, title: parsed.title, source: parsed.source, total: plan.messages.length, fileKey: record.fileKey, sealing };
    if (sealing) {
      rememberImportNames(importId, meId, plan.messages[0].header ?? {});
      setKeyRotation(sealing.chatId, plan.messages.length);
    }
    try {
      const done = await runImport({
        importId, chat: plan, fromIndex, uploaded: sealing ? {} : uploaded, sealing, signal: abortRef.current.signal,
        noticeText: (notice) => noticeText(notice, translations),
        stickerPackTitle: t.stickerPack,
        onProgress: (next) => {
          setProgress(next);
          setActiveImport({ importId, chatId: record.chatId, done: next.done, total: next.total, waitingSeconds: next.waitingSeconds });
        },
        onUploaded: (next) => {
          runRef.current = { importId, uploaded: sealing ? {} : next, sealing };
          resume.remember({ ...base, uploaded: sealing ? {} : next });
        },
      }, (path) => reader().file(path));
      resume.forget();
      setResult(done);
      setStep('done');
      onDone?.(done);
    } catch (caught) {
      if (caught instanceof ImportRunError && caught.code === 'cancelled') return;
      const range = caught instanceof ImportRunError ? caught.refused : undefined;
      if (range) setError(fillTemplate(t.errors.refused, { from: range.from.toLocaleString(), to: range.to.toLocaleString() }));
      else setError(caught instanceof EncryptionUnavailable ? t.errors.encryptionUnavailable : t.errors.stopped);
    } finally {
      if (sealing) setKeyRotation(sealing.chatId, null);
      setActiveImport(null);
    }
  }, [meId, onDone, reader, resume, t, translations]);

  const chooseFiles = useCallback(async (picked: File[]) => {
    if (!picked.length) return;
    setBusy(true);
    setError(null);
    try {
      const parsed = await reader().open(picked);
      const limit = limitErrorText(parsed, t);
      if (limit) {
        setError(limit);
        return;
      }
      setFiles(picked);
      setChat(parsed);
      setTarget((current) => current ?? { kind: 'newGroup', title: parsed.title });
      const pending = resume.pending;
      if (!pending) setStep('preview');
      else if (pending.record.fileKey !== fileKeyOf(picked)) setError(t.errors.wrongFile);
      else {
        const { record, current } = pending;
        void guarded(() => execute(parsed, record.importId, current.next_index, record.uploaded, record));
      }
    } catch (caught) {
      setError(parseErrorText(caught, t));
    } finally {
      setBusy(false);
    }
  }, [execute, guarded, reader, resume.pending, t]);

  const reparse = useCallback(async (order: DateOrder, timeZone?: string) => {
    setBusy(true);
    try {
      setChat(await reader().reparse(order, timeZone));
    } finally {
      setBusy(false);
    }
  }, [reader]);
  const switchDateOrder = useCallback((order: DateOrder) => reparse(order, chat?.timeZone), [chat?.timeZone, reparse]);
  const switchTimeZone = useCallback((timeZone: string) => reparse(chat?.dateOrder ?? 'dmy', timeZone), [chat?.dateOrder, reparse]);

  const start = useCallback(async () => {
    if (!chat || !target) return;
    setBusy(true);
    setError(null);
    await guarded(async () => {
      let chatId = target.kind === 'chat' ? target.chatId : null;
      if (chatId === null) {
        const group = await importCalls.createGroup(chat.title.slice(0, 64));
        if (group.error) {
          setBusy(false);
          setError(t.errors.startFailed);
          return;
        }
        chatId = group.data.id;
        setTarget({ kind: 'chat', chatId });
      }
      let sealing: Sealing | undefined;
      try {
        const read = await importCalls.readChat(chatId);
        if (read.error) throw read.error;
        const memberIds = sealingMembers(read.data, meId);
        sealing = memberIds ? { chatId: String(chatId), memberIds, keys: createSealedKeys(chat, assignments) } : undefined;
      } catch (caught) {
        setBusy(false);
        setError(caught instanceof EncryptionUnavailable ? t.errors.encryptionUnavailable : t.errors.startFailed);
        return;
      }
      const started = await importCalls.start(chatId, sealing ? sealedStartRequest(chat, assignments, sealing.keys) : startRequest(chat, assignments));
      setBusy(false);
      if (started.error) {
        setError(startErrorText(started.error, t));
        return;
      }
      const record = { chatId: started.data.chat_id, fileKey: fileKeyOf(files), sealing };
      const total = chat.messages.length + (sealing ? 1 : 0);
      resume.remember({ ...record, importId: started.data.id, title: chat.title, source: chat.source, total, uploaded: {} });
      await execute(chat, started.data.id, 0, {}, record);
    });
  }, [assignments, chat, execute, files, guarded, meId, resume, t, target]);

  const retry = useCallback(async () => {
    const run = runRef.current;
    if (!chat || !run) return;
    const { importId, uploaded, sealing } = run;
    const current = await importCalls.get(importId);
    if (current.error) {
      setError(t.errors.stopped);
      return;
    }
    const record = { chatId: current.data.chat_id, fileKey: fileKeyOf(files), sealing };
    void guarded(() => execute(chat, importId, current.data.next_index, uploaded, record));
  }, [chat, execute, files, guarded, t.errors.stopped]);

  const pause = useCallback(() => {
    abortRef.current?.abort();
    setError(t.stop.paused);
  }, [t.stop.paused]);

  const stopAndRemove = useCallback(async () => {
    abortRef.current?.abort();
    const run = runRef.current;
    if (run) {
      const removed = await importCalls.remove(run.importId);
      if (removed.error && errorStatus(removed.error) !== 404) {
        setError(t.stop.removeFailed);
        return false;
      }
    }
    resume.forget();
    return true;
  }, [resume, t.stop.removeFailed]);

  const toSenders = useCallback((members: readonly ImportMember[]) => {
    if (!chat) return;
    setAssignments(suggestAssignments(chat.senders, members, meId));
    setStep('senders');
  }, [chat, meId]);

  return {
    step, setStep, busy, error, chat, target, setTarget, assignments, setAssignments, progress, result, running,
    pending: resume.pending, discardPending: resume.discard, chooseFiles, switchDateOrder, switchTimeZone, toSenders, start, retry, pause, stopAndRemove,
  };
};
