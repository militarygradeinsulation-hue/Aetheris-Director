import { CaptionSegment, ColorGradeSettings } from '../types';

function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(Math.min(999, n)).padStart(3, '0');
  return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)},${pad3(ms)}`;
}

function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(',', '.');
}

/**
 * Formats timestamped caption segments into standard SubRip (.srt) subtitle format.
 */
export function formatSegmentsToSrt(segments: CaptionSegment[]): string {
  if (!segments.length) return '';
  return segments
    .map(
      (seg, idx) =>
        `${idx + 1}\n${formatSrtTime(seg.startTime)} --> ${formatSrtTime(seg.endTime)}\n${seg.text.trim()}`
    )
    .join('\n\n');
}

/**
 * Formats timestamped caption segments into standard WebVTT (.vtt) subtitle format.
 */
export function formatSegmentsToVtt(segments: CaptionSegment[]): string {
  if (!segments.length) return 'WEBVTT\n';
  const body = segments
    .map(
      (seg, idx) =>
        `${idx + 1}\n${formatVttTime(seg.startTime)} --> ${formatVttTime(seg.endTime)}\n${seg.text.trim()}`
    )
    .join('\n\n');
  return `WEBVTT\n\n${body}`;
}

/**
 * Triggers a browser download for a generated text/caption file (.srt, .vtt, .txt).
 */
export function downloadTextFile(
  content: string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8'
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Reads a local File into a base64 string (without data URI prefix) and its MIME type.
 */
export function fileToRawBase64(
  file: File
): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const base64 = reader.result.replace(/^data:[^;]+;base64,/, '');
        resolve({ base64, mimeType: file.type || 'video/mp4' });
      } else {
        reject(new Error('Failed to read file as base64.'));
      }
    };
    reader.onerror = () => reject(new Error('Error reading local media file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Decodes a real audio URL (base64 data URI or object URL) via Web Audio API
 * and returns the exact duration in seconds plus 24 real normalized waveform peaks (5..100).
 */
export async function analyzeAudioUrl(
  audioUrl: string,
  barCount = 24
): Promise<{ durationSeconds: number; waveformPeaks: number[] }> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const response = await fetch(audioUrl);
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const rawData = audioBuffer.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(rawData.length / barCount));
    const peaks: number[] = [];
    let maxPeak = 0.001;

    for (let i = 0; i < barCount; i++) {
      const start = i * blockSize;
      let sum = 0;
      for (let j = 0; j < blockSize && start + j < rawData.length; j++) {
        const sample = Math.abs(rawData[start + j]);
        if (sample > sum) sum = sample;
      }
      peaks.push(sum);
      if (sum > maxPeak) maxPeak = sum;
    }

    const normalizedPeaks = peaks.map((p) =>
      Math.max(8, Math.min(100, Math.round((p / maxPeak) * 95)))
    );

    return {
      durationSeconds: Number(Math.max(1, audioBuffer.duration).toFixed(2)),
      waveformPeaks: normalizedPeaks,
    };
  } finally {
    ctx.close().catch(() => {});
  }
}

/**
 * Encodes a Web Audio API AudioBuffer into a standard 16-bit PCM RIFF WAVE (.wav) Blob.
 */
export function encodeAudioBufferToWavBlob(audioBuffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, audioBuffer.numberOfChannels || 1);
  const sampleRate = audioBuffer.sampleRate || 44100;
  const numFrames = audioBuffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;

  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format = 1
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(audioBuffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Detaches and extracts the embedded audio stream from an uploaded video file or video URL,
 * returning a standalone playable/downloadable .wav Blob URL, exact duration, and 24 waveform peaks.
 */
export async function extractAudioFromVideoUrl(
  videoUrl: string,
  fallbackDuration = 5,
  barCount = 24
): Promise<{
  wavBlobUrl: string;
  durationSeconds: number;
  waveformPeaks: number[];
  hasEmbeddedAudio: boolean;
}> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const response = await fetch(videoUrl);
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);

    const rawData = audioBuffer.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(rawData.length / barCount));
    const peaks: number[] = [];
    let maxPeak = 0.0001;

    for (let i = 0; i < barCount; i++) {
      const start = i * blockSize;
      let sum = 0;
      for (let j = 0; j < blockSize && start + j < rawData.length; j++) {
        const sample = Math.abs(rawData[start + j]);
        if (sample > sum) sum = sample;
      }
      peaks.push(sum);
      if (sum > maxPeak) maxPeak = sum;
    }

    const normalizedPeaks = peaks.map((p) =>
      Math.max(8, Math.min(100, Math.round((p / maxPeak) * 95)))
    );

    const wavBlob = encodeAudioBufferToWavBlob(audioBuffer);
    const wavBlobUrl = URL.createObjectURL(wavBlob);

    return {
      wavBlobUrl,
      durationSeconds: Number(Math.max(1, audioBuffer.duration).toFixed(2)),
      waveformPeaks: normalizedPeaks,
      hasEmbeddedAudio: maxPeak > 0.001,
    };
  } catch {
    // If the video container has no embedded audio stream (e.g. silent AI video clip),
    // generate a clean silent WAV stem of the clip's duration so detaching still succeeds cleanly.
    const dur = Math.max(1, fallbackDuration);
    const silentBuffer = ctx.createBuffer(1, Math.floor(24000 * dur), 24000);
    const wavBlob = encodeAudioBufferToWavBlob(silentBuffer);
    const wavBlobUrl = URL.createObjectURL(wavBlob);
    return {
      wavBlobUrl,
      durationSeconds: Number(dur.toFixed(2)),
      waveformPeaks: Array.from({ length: barCount }, () => 10),
      hasEmbeddedAudio: false,
    };
  } finally {
    ctx.close().catch(() => {});
  }
}

/**
 * Inspects a real video URL (data URI or blob URL) to extract its true duration
 * and captures a real poster thumbnail frame via an offscreen canvas.
 */
export function inspectVideoUrl(
  videoUrl: string
): Promise<{ durationSeconds: number; thumbnailUrl: string }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
    };

    video.onloadedmetadata = () => {
      const duration =
        Number.isFinite(video.duration) && video.duration > 0
          ? Number(video.duration.toFixed(2))
          : 5;
      video.currentTime = Math.min(0.2, duration / 2);
    };

    video.onseeked = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        }
        const thumbnailUrl = canvas.toDataURL('image/jpeg', 0.82);
        const durationSeconds =
          Number.isFinite(video.duration) && video.duration > 0
            ? Number(video.duration.toFixed(2))
            : 5;
        cleanup();
        resolve({ durationSeconds, thumbnailUrl });
      } catch (err) {
        cleanup();
        reject(err);
      }
    };

    video.onerror = () => {
      cleanup();
      reject(new Error('Unable to decode video stream metadata.'));
    };

    video.src = videoUrl;
  });
}

/**
 * Samples actual pixels from an HTMLVideoElement or HTMLImageElement on a 24-column
 * analysis canvas and applies the active color grade offsets to return real RGB IRE values.
 */
export function sampleRealRgbParade(
  sourceEl: HTMLVideoElement | HTMLImageElement | null,
  grade: ColorGradeSettings,
  isGradeActive: boolean,
  columns = 24
): { rHeight: number; gHeight: number; bHeight: number }[] {
  const zeroParade = Array.from({ length: columns }, () => ({
    rHeight: 2,
    gHeight: 2,
    bHeight: 2,
  }));

  if (!sourceEl) return zeroParade;

  try {
    const canvas = document.createElement('canvas');
    const width = columns;
    const height = 16;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return zeroParade;

    ctx.drawImage(sourceEl, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height).data;

    const expGain = isGradeActive ? 1 + grade.exposure / 100 : 1;
    const rOffset = isGradeActive
      ? (grade.liftR + grade.gammaR + grade.gainR) * 0.9 + grade.temperature * 0.5
      : 0;
    const gOffset = isGradeActive
      ? (grade.liftG + grade.gammaG + grade.gainG) * 0.9 - grade.tint * 0.4
      : 0;
    const bOffset = isGradeActive
      ? (grade.liftB + grade.gammaB + grade.gainB) * 0.9 - grade.temperature * 0.5
      : 0;

    const result: { rHeight: number; gHeight: number; bHeight: number }[] = [];

    for (let x = 0; x < width; x++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      for (let y = 0; y < height; y++) {
        const idx = (y * width + x) * 4;
        rSum += imgData[idx];
        gSum += imgData[idx + 1];
        bSum += imgData[idx + 2];
      }
      const rAvg = (rSum / height) * expGain + rOffset;
      const gAvg = (gSum / height) * expGain + gOffset;
      const bAvg = (bSum / height) * expGain + bOffset;

      result.push({
        rHeight: Math.max(4, Math.min(98, Math.round((rAvg / 255) * 96))),
        gHeight: Math.max(4, Math.min(98, Math.round((gAvg / 255) * 96))),
        bHeight: Math.max(4, Math.min(98, Math.round((bAvg / 255) * 96))),
      });
    }
    return result;
  } catch {
    return zeroParade;
  }
}
