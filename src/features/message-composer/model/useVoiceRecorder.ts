import { getApiBaseUrl } from '@/shared/api/config';
import type { EntityId } from '@/shared/api/entityId';
import { useEffect, useRef, useState } from 'react';
import { uploadWithProgress } from '@/shared/api/uploadWithProgress';
import { useVoicePreview } from './useVoicePreview';

const BASE_URL = getApiBaseUrl();
const OPUS_AUDIO_BITS_PER_SECOND = 32_000;
const MIN_RECORDING_MS = 1000;
const RECORDING_TOO_SHORT_MESSAGE = 'Recording was too short and was not sent. Hold the mic to record, or slide up to lock it.';
const OPUS_MIME_TYPES = [
  'audio/ogg;codecs=opus',
  'audio/ogg; codecs=opus',
  'audio/webm;codecs=opus',
  'audio/webm; codecs=opus',
];

interface RecordingSession {
  chunks: Blob[];
  startedAt: number;
  pausedMs: number;
  pausedAt: number | null;
  discard: boolean;
  preview: boolean;
}

export type { VoicePreview } from './useVoicePreview';

export type VoiceUpload = (request: { url: string; formData: FormData; onProgress?: (percent: number) => void }) => Promise<unknown>;

export const recordedMs = (session: Pick<RecordingSession, 'startedAt' | 'pausedMs' | 'pausedAt'>, now: number) => (
  now - session.startedAt - session.pausedMs - (session.pausedAt === null ? 0 : now - session.pausedAt)
);

interface VoiceRecorderOptions {
  chatId: EntityId;
  isDisabled: boolean;
  disableVoice: boolean;
  onVoiceUploadStart?: (file: Blob, fileName: string, fileType?: string) => number | null;
  getReplyToId?: () => EntityId | null;
  onVoiceUploadProgress?: (messageId: EntityId, percent: number) => void;
  onVoiceUploadError?: (messageId: EntityId, errorMessage?: string) => void;
  onVoiceUploadComplete?: (messageId: EntityId, created?: unknown) => void;
  upload?: VoiceUpload;
}

const getSupportedOpusMimeType = () => {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
  return OPUS_MIME_TYPES.find((mimeType) => MediaRecorder.isTypeSupported(mimeType)) || '';
};

const getVoiceMessageFileName = (mimeType: string) => {
  if (mimeType.includes('wav')) return 'voice_message.wav';
  return mimeType.includes('webm') ? 'voice_message.webm' : 'voice_message.opus';
};

export const useVoiceRecorder = ({
  chatId,
  isDisabled,
  disableVoice,
  onVoiceUploadStart,
  getReplyToId,
  onVoiceUploadProgress,
  onVoiceUploadError,
  onVoiceUploadComplete,
  upload = uploadWithProgress,
}: VoiceRecorderOptions) => {
  const [isRecording, setIsRecording] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingSessionRef = useRef<RecordingSession | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordingIntentRef = useRef(false);
  const uploadVoice = async (audioBlob: Blob) => {
    const formData = new FormData();
    const voiceFileName = getVoiceMessageFileName(audioBlob.type);
    const replyToId = getReplyToId?.() ?? null;
    const optimisticMessageId = onVoiceUploadStart?.(audioBlob, voiceFileName, 'voice') ?? null;
    formData.append('file', audioBlob, voiceFileName);
    formData.append('chat_id', chatId.toString());
    if (replyToId != null) formData.append('reply_to', String(replyToId));
    if (optimisticMessageId !== null) formData.append('client_temp_id', String(optimisticMessageId));
    try {
      const created = await upload({
        url: `${BASE_URL}/messages/vm`,
        formData,
        onProgress: (percent) => {
          if (optimisticMessageId !== null) onVoiceUploadProgress?.(optimisticMessageId, percent);
        },
      });
      if (optimisticMessageId !== null) onVoiceUploadComplete?.(optimisticMessageId, created);
    } catch (error) {
      console.error('Error sending voice message:', error);
      if (optimisticMessageId !== null) {
        onVoiceUploadError?.(optimisticMessageId, 'Failed to send voice message. Please try again.');
      }
      setErrorMessage('Failed to send voice message. Please try again.');
    }
  };

  const { preview, showPreview, sendPreview, discardPreview, setPreviewTrim } = useVoicePreview(uploadVoice, setErrorMessage);

  const startRecording = async () => {
    if (disableVoice || isDisabled) return;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        setErrorMessage('Voice recording is not supported in this browser.');
        return;
      }
      const opusMimeType = getSupportedOpusMimeType();
      if (!opusMimeType) {
        setErrorMessage('Opus voice recording is not supported in this browser.');
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      if (!recordingIntentRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      setLiveStream(stream);
      const session: RecordingSession = { chunks: [], startedAt: 0, pausedMs: 0, pausedAt: null, discard: false, preview: false };
      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: opusMimeType,
        audioBitsPerSecond: OPUS_AUDIO_BITS_PER_SECOND,
      });
      mediaRecorderRef.current = mediaRecorder;
      recordingSessionRef.current = session;

      const releaseStream = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (streamRef.current === stream) streamRef.current = null;
        setLiveStream((current) => (current === stream ? null : current));
      };
      const releaseRecorder = () => {
        releaseStream();
        if (mediaRecorderRef.current === mediaRecorder) mediaRecorderRef.current = null;
        if (recordingSessionRef.current === session) recordingSessionRef.current = null;
      };

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) session.chunks.push(event.data);
      };
      mediaRecorder.onstop = async () => {
        releaseStream();
        if (session.discard) {
          session.chunks = [];
          releaseRecorder();
          return;
        }
        const audioBlob = new Blob(session.chunks, { type: mediaRecorder.mimeType || opusMimeType });
        session.chunks = [];
        if (audioBlob.size === 0) {
          setErrorMessage('Voice message was empty. Please try recording again.');
          releaseRecorder();
          return;
        }
        if (session.preview) {
          releaseRecorder();
          showPreview(audioBlob, recordedMs(session, session.pausedAt ?? performance.now()) / 1000);
          return;
        }
        try {
          await uploadVoice(audioBlob);
        } finally {
          releaseRecorder();
        }
      };
      mediaRecorder.start();
      session.startedAt = performance.now();
      setIsRecording(true);
      setErrorMessage(null);
      timerRef.current = setInterval(() => setRecordingDuration((prev) => prev + 1), 1000);
    } catch (error) {
      console.error('Error accessing microphone:', error);
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        setErrorMessage('Microphone access was denied. Please allow access in your browser settings.');
      } else if (error instanceof DOMException && error.name === 'NotFoundError') {
        setErrorMessage('No microphone found. Please connect a microphone and try again.');
      } else {
        setErrorMessage('Failed to access microphone. Please check your settings.');
      }
      if (!mediaRecorderRef.current && streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    }
  };

  const stopRecording = ({ discard = false, preview: toPreview = false }: { discard?: boolean; preview?: boolean } = {}) => {
    recordingIntentRef.current = false;
    const session = recordingSessionRef.current;
    const recorder = mediaRecorderRef.current;
    if (session && recorder && recorder.state !== 'inactive') {
      session.preview = toPreview;
      if (session.pausedAt === null && toPreview) session.pausedAt = performance.now();
      if (discard) {
        session.discard = true;
      } else if (recordedMs(session, performance.now()) < MIN_RECORDING_MS) {
        session.discard = true;
        setErrorMessage(RECORDING_TOO_SHORT_MESSAGE);
      }
      recorder.stop();
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsRecording(false);
    setIsPaused(false);
    setRecordingDuration(0);
  };

  const togglePause = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    const session = recordingSessionRef.current;
    if (recorder.state === 'recording') {
      recorder.pause();
      if (session) session.pausedAt = performance.now();
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setIsPaused(true);
      return;
    }
    recorder.resume();
    if (session?.pausedAt != null) {
      session.pausedMs += performance.now() - session.pausedAt;
      session.pausedAt = null;
    }
    timerRef.current = setInterval(() => setRecordingDuration((prev) => prev + 1), 1000);
    setIsPaused(false);
  };

  useEffect(() => () => {
    stopRecording({ discard: true });
    discardPreview();
    if (streamRef.current && !mediaRecorderRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, [chatId, discardPreview]);

  const handleStartRecording = async () => {
    if (disableVoice || isDisabled) return;
    recordingIntentRef.current = true;
    setIsStarting(true);
    try {
      await startRecording();
    } finally {
      setIsStarting(false);
      if (mediaRecorderRef.current?.state !== 'recording') recordingIntentRef.current = false;
    }
  };

  return {
    isRecording,
    isStarting,
    recordingDuration,
    liveStream,
    isPaused,
    togglePause,
    errorMessage,
    setErrorMessage,
    stopRecording,
    handleStartRecording,
    preview,
    sendPreview,
    discardPreview,
    setPreviewTrim,
  };
};
