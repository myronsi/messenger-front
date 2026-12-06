import { ALL_FORMATS, BlobSource, BufferTarget, canEncodeAudio, canEncodeVideo, Conversion, Input, Mp4OutputFormat, Output } from 'mediabunny';
import {
  COPY_AUDIO_BITRATE, COPY_MAX_FRAME_RATE, COPY_VIDEO_BITRATE, copySize, needsSmallerCopy, type SmallerCopy,
} from './videoCopyRule';

export type CopyReply = { type: 'progress'; progress: number } | { type: 'done'; copy: SmallerCopy } | { type: 'skip' };

const post = (reply: CopyReply) => (self as unknown as Worker).postMessage(reply);

const encode = async (file: File): Promise<CopyReply> => {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const video = await input.getPrimaryVideoTrack();
  if (!video) return { type: 'skip' };
  const facts = { width: video.displayWidth, height: video.displayHeight, durationMs: (await input.computeDuration()) * 1000, size: file.size };
  if (!needsSmallerCopy(facts)) return { type: 'skip' };
  const size = copySize(facts.width, facts.height);
  if (!await canEncodeVideo('avc', { ...size, bitrate: COPY_VIDEO_BITRATE })) return { type: 'skip' };
  if (await input.getPrimaryAudioTrack() && !await canEncodeAudio('aac', { bitrate: COPY_AUDIO_BITRATE })) return { type: 'skip' };
  const { averagePacketRate } = await video.computePacketStats(100);
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const conversion = await Conversion.init({
    input, output, tracks: 'primary', showWarnings: false,
    video: {
      ...size, fit: 'fill', codec: 'avc', bitrate: COPY_VIDEO_BITRATE, forceTranscode: true,
      ...(averagePacketRate > COPY_MAX_FRAME_RATE ? { frameRate: COPY_MAX_FRAME_RATE } : {}),
    },
    audio: { codec: 'aac', bitrate: COPY_AUDIO_BITRATE, forceTranscode: true },
  });
  if (!conversion.isValid || conversion.discardedTracks.length) return { type: 'skip' };
  conversion.onProgress = (progress) => post({ type: 'progress', progress });
  await conversion.execute();
  if (!target.buffer || target.buffer.byteLength >= file.size) return { type: 'skip' };
  return { type: 'done', copy: { blob: new Blob([target.buffer], { type: 'video/mp4' }), w: size.width, h: size.height } };
};

self.onmessage = (event: MessageEvent<{ file: File }>) => {
  encode(event.data.file).then(post, () => post({ type: 'skip' }));
};
