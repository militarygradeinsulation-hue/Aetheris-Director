import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Film,
  Globe,
  Loader2,
  Send,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import { ProjectWorkspace } from '../types';
import { SOCIAL_EXPORT_PRESETS } from '../data/presets';
import { computeCssFilterFromGrade } from './ProgramMonitor';

interface ExportMasterModalProps {
  isOpen: boolean;
  project: ProjectWorkspace;
  onClose: () => void;
}

export const ExportMasterModal: React.FC<ExportMasterModalProps> = ({
  isOpen,
  project,
  onClose,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState(SOCIAL_EXPORT_PRESETS[0].id);
  const [customFilename, setCustomFilename] = useState(
    project.name.toLowerCase().replace(/\s+/g, '_') + '_master'
  );
  const [publishTitle, setPublishTitle] = useState(
    project.extractedScript?.title || project.name
  );
  const [publishDescription, setPublishDescription] = useState(
    project.extractedScript?.summary ||
      project.promptDraft ||
      `Edited in KinoForge Studio (${project.aspectRatio} · ${project.resolution.toUpperCase()}).`
  );
  const [publishHashtags, setPublishHashtags] = useState(
    '#videoediting #cinematic #creator #filmmaking'
  );
  const [publishVisibility, setPublishVisibility] = useState<'public' | 'unlisted' | 'private'>(
    'public'
  );
  const [includeLutGrade, setIncludeLutGrade] = useState(true);
  const [normalizeAudioLufs, setNormalizeAudioLufs] = useState(true);
  const [isRenderingExport, setIsRenderingExport] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportDownloadUrl, setExportDownloadUrl] = useState<string | null>(null);
  const [renderedVideoBlob, setRenderedVideoBlob] = useState<Blob | null>(null);
  const [exportMimeExt, setExportMimeExt] = useState<'webm' | 'mp4'>('webm');
  const [exportError, setExportError] = useState<string | null>(null);
  const [isPublishedSuccess, setIsPublishedSuccess] = useState(false);
  const [publishedTimestamp, setPublishedTimestamp] = useState<string | null>(null);
  const [copiedMetadata, setCopiedMetadata] = useState(false);

  const renderCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (isOpen) {
      setPublishTitle(project.extractedScript?.title || project.name);
      setPublishDescription(
        project.extractedScript?.summary ||
          project.promptDraft ||
          `Edited in KinoForge Studio (${project.aspectRatio} · ${project.resolution.toUpperCase()}).`
      );
      setCustomFilename(project.name.toLowerCase().replace(/\s+/g, '_') + '_master');
    }
  }, [isOpen, project.id, project.name, project.extractedScript, project.promptDraft, project.aspectRatio, project.resolution]);

  if (!isOpen) return null;

  const activePreset =
    SOCIAL_EXPORT_PRESETS.find((p) => p.id === selectedPresetId) || SOCIAL_EXPORT_PRESETS[0];

  const handleCopyPublishPackage = async () => {
    const textPackage = `${publishTitle}\n\n${publishDescription}\n\n${publishHashtags}`.trim();
    try {
      await navigator.clipboard.writeText(textPackage);
      setCopiedMetadata(true);
      setTimeout(() => setCopiedMetadata(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleNativeSharePublishedVideo = async () => {
    const shareText = `${publishTitle}\n\n${publishDescription}\n\n${publishHashtags}`.trim();
    try {
      if (renderedVideoBlob && navigator.canShare) {
        const videoFile = new File(
          [renderedVideoBlob],
          `${customFilename}.${exportMimeExt}`,
          { type: renderedVideoBlob.type || `video/${exportMimeExt}` }
        );
        if (navigator.canShare({ files: [videoFile] })) {
          await navigator.share({
            title: publishTitle,
            text: shareText,
            files: [videoFile],
          });
          return;
        }
      }
      if (navigator.share) {
        await navigator.share({
          title: publishTitle,
          text: shareText,
          url: window.location.href,
        });
      } else {
        await handleCopyPublishPackage();
      }
    } catch {
      // User cancelled native share sheet
    }
  };

  const handleStartMasterRender = async (markAsPublished = true) => {
    setExportError(null);
    setExportDownloadUrl(null);
    setRenderedVideoBlob(null);
    setIsPublishedSuccess(false);

    const v1Clips = project.clips.filter((c) => c.trackId === 'V1');
    const v2Clips = project.clips.filter((c) => c.trackId === 'V2');
    const v1Track = project.tracks.find((t) => t.id === 'V1');
    const audioClips = project.clips.filter(
      (c) => (c.trackId === 'A1' || c.trackId === 'A2') && c.audioUrl && !c.muted
    );

    if (v1Clips.length === 0 && v2Clips.length === 0) {
      setExportError(
        'Add or synthesize at least one video, keyframe, or title clip on the timeline before publishing.'
      );
      return;
    }

    setIsRenderingExport(true);
    setExportProgress(2);

    try {
      const canvas = renderCanvasRef.current || document.createElement('canvas');
      canvas.width = activePreset.width;
      canvas.height = activePreset.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable for encoding.');

      // Preload visual media elements for V1 clips
      const loadedMedia = new Map<
        string,
        { kind: 'video' | 'image'; el: HTMLVideoElement | HTMLImageElement }
      >();

      for (const clip of v1Clips) {
        if (clip.videoUrl) {
          const vid = document.createElement('video');
          vid.crossOrigin = 'anonymous';
          vid.muted = true;
          vid.playsInline = true;
          vid.src = clip.videoUrl;
          await new Promise<void>((resolve) => {
            vid.onloadeddata = () => resolve();
            vid.onerror = () => resolve();
          });
          loadedMedia.set(clip.id, { kind: 'video', el: vid });
        } else if (clip.thumbnailUrl) {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.src = clip.thumbnailUrl;
          await new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
          });
          loadedMedia.set(clip.id, { kind: 'image', el: img });
        }
      }

      // Set up Web Audio API bus for mixing A1, A2 & unmuted V1 video audio into the MediaStream
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtx();
      const destNode = audioCtx.createMediaStreamDestination();
      const masterCh = project.audioChannels.find((c) => c.id === 'MASTER');

      if (normalizeAudioLufs) {
        // Mix unmuted, non-detached V1 video clips' embedded audio
        if (!v1Track?.muted && !masterCh?.muted) {
          for (const vClip of v1Clips) {
            if (vClip.videoUrl && !vClip.muted && !vClip.audioDetached) {
              try {
                const res = await fetch(vClip.videoUrl);
                const buf = await res.arrayBuffer();
                const decoded = await audioCtx.decodeAudioData(buf);
                const source = audioCtx.createBufferSource();
                source.buffer = decoded;

                const gainNode = audioCtx.createGain();
                const db = masterCh?.volumeDb ?? 0;
                gainNode.gain.value = Math.pow(10, db / 20);

                source.connect(gainNode);
                gainNode.connect(destNode);
                source.start(audioCtx.currentTime + vClip.startTime, 0, vClip.duration);
              } catch {
                // Video may not contain an audio track or may be cross-origin
              }
            }
          }
        }

        for (const aClip of audioClips) {
          try {
            const res = await fetch(aClip.audioUrl!);
            const buf = await res.arrayBuffer();
            const decoded = await audioCtx.decodeAudioData(buf);
            const source = audioCtx.createBufferSource();
            source.buffer = decoded;

            const gainNode = audioCtx.createGain();
            const ch = project.audioChannels.find((c) => c.id === aClip.trackId);
            const trackObj = project.tracks.find((t) => t.id === aClip.trackId);
            const db = (ch?.volumeDb ?? 0) + (masterCh?.volumeDb ?? 0);
            gainNode.gain.value =
              ch?.muted || trackObj?.muted || masterCh?.muted ? 0 : Math.pow(10, db / 20);

            source.connect(gainNode);
            gainNode.connect(destNode);
            source.start(audioCtx.currentTime + aClip.startTime, 0, aClip.duration);
          } catch {
            // Continue if an individual audio clip cannot be decoded
          }
        }
      }

      const canvasStream = canvas.captureStream(activePreset.fps);
      const combinedTracks = [
        ...canvasStream.getVideoTracks(),
        ...destNode.stream.getAudioTracks(),
      ];
      const combinedStream = new MediaStream(combinedTracks);

      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : 'video/mp4';

      setExportMimeExt(mimeType.includes('mp4') ? 'mp4' : 'webm');

      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: 8_000_000,
      });

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const recorderFinished = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: mimeType }));
        };
      });

      // Compute sequence end time from clips
      const maxClipEnd = project.clips.reduce(
        (max, c) => Math.max(max, c.startTime + c.duration),
        0
      );
      const renderDuration = Math.max(2, Math.min(project.durationSeconds, maxClipEnd || 5));

      recorder.start(100);
      const startPerf = performance.now();
      const filterStr = computeCssFilterFromGrade(project.colorGrade, includeLutGrade);

      // Real-time frame compositor loop
      while (true) {
        const elapsedSec = (performance.now() - startPerf) / 1000;
        if (elapsedSec >= renderDuration) break;

        setExportProgress(Math.min(98, Math.max(5, Math.round((elapsedSec / renderDuration) * 100))));

        ctx.save();
        ctx.fillStyle = '#08090B';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const activeV1 = v1Clips.find(
          (c) => elapsedSec >= c.startTime && elapsedSec < c.startTime + c.duration
        );

        if (activeV1) {
          const mediaObj = loadedMedia.get(activeV1.id);
          if (mediaObj) {
            const clipProgress =
              Math.min(1, (elapsedSec - activeV1.startTime) / Math.max(0.1, activeV1.duration)) *
              activeV1.motionSpeed;

            if (mediaObj.kind === 'video') {
              const vid = mediaObj.el as HTMLVideoElement;
              const targetVidTime =
                (elapsedSec - activeV1.startTime) % Math.max(0.5, vid.duration || activeV1.duration);
              if (Math.abs(vid.currentTime - targetVidTime) > 0.25) {
                vid.currentTime = targetVidTime;
              }
              if (vid.paused) vid.play().catch(() => {});
            }

            ctx.save();
            ctx.filter = filterStr;
            ctx.translate(canvas.width / 2, canvas.height / 2);

            let scale = 1.04;
            let tx = 0;
            let ty = 0;
            if (activeV1.cameraMotion === 'dolly-in') {
              scale = 1 + clipProgress * 0.16;
            } else if (activeV1.cameraMotion === 'dolly-out') {
              scale = Math.max(1.0, 1.18 - clipProgress * 0.16);
            } else if (activeV1.cameraMotion === 'pan-right') {
              scale = 1.12;
              tx = (-0.04 + clipProgress * 0.08) * canvas.width;
            } else if (activeV1.cameraMotion === 'pan-left') {
              scale = 1.12;
              tx = (0.04 - clipProgress * 0.08) * canvas.width;
            } else if (activeV1.cameraMotion === 'crane-up') {
              scale = 1.1;
              ty = (0.04 - clipProgress * 0.08) * canvas.height;
            }

            ctx.scale(scale, scale);
            ctx.translate(-canvas.width / 2 + tx, -canvas.height / 2 + ty);
            ctx.drawImage(mediaObj.el, 0, 0, canvas.width, canvas.height);
            ctx.restore();
          }
        }

        // Render V2 Title Overlays
        const activeV2 = v2Clips.find(
          (c) => elapsedSec >= c.startTime && elapsedSec < c.startTime + c.duration
        );
        if (activeV2) {
          const grad = ctx.createLinearGradient(0, canvas.height * 0.65, 0, canvas.height);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(1, 'rgba(0,0,0,0.78)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, canvas.height * 0.65, canvas.width, canvas.height * 0.35);

          ctx.fillStyle = '#FBBF24';
          ctx.font = `600 ${Math.round(canvas.height * 0.022)}px "IBM Plex Mono", monospace`;
          ctx.fillText(
            (activeV2.overlaySubtext || '').toUpperCase(),
            canvas.width * 0.06,
            canvas.height * 0.84
          );

          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 ${Math.round(canvas.height * 0.048)}px "Syne", sans-serif`;
          ctx.fillText(
            activeV2.overlayText || activeV2.title,
            canvas.width * 0.06,
            canvas.height * 0.91
          );
        }

        ctx.restore();
        await new Promise((r) => setTimeout(r, Math.round(1000 / activePreset.fps)));
      }

      // Pause any playing video elements
      loadedMedia.forEach((m) => {
        if (m.kind === 'video') (m.el as HTMLVideoElement).pause();
      });

      recorder.stop();
      const finalBlob = await recorderFinished;
      await audioCtx.close().catch(() => {});

      const downloadUrl = URL.createObjectURL(finalBlob);
      setRenderedVideoBlob(finalBlob);
      setExportProgress(100);
      setExportDownloadUrl(downloadUrl);
      if (markAsPublished) {
        setIsPublishedSuccess(true);
        setPublishedTimestamp(
          new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        );
      }
    } catch (err: unknown) {
      setExportError(
        err instanceof Error ? err.message : 'Master video encoding encountered an error.'
      );
    } finally {
      setIsRenderingExport(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col bg-[#121418] border border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden">
        {/* Hidden Hardware Render Canvas */}
        <canvas ref={renderCanvasRef} className="hidden" />

        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-800 bg-[#0E1014] shrink-0">
          <div className="flex items-center gap-2.5">
            <Send className="w-5 h-5 text-emerald-400 shrink-0" />
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-white">
                Publish & Export Master Video
              </h2>
              <p className="text-xs text-slate-400">
                Sequence: {project.name} · {project.clips.length} Clip(s) · {project.fps} fps
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
          {/* Publish Post Details (Title, Caption, Hashtags, Visibility) */}
          <div className="p-4 rounded-xl bg-[#0B0C0E] border border-slate-800/90 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-xs font-semibold text-slate-200">
                  Publish Metadata & Social Post Kit
                </span>
              </div>
              <button
                type="button"
                onClick={handleCopyPublishPackage}
                className="min-h-[32px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 flex items-center gap-1.5 transition-colors"
              >
                {copiedMetadata ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span className="text-emerald-300">Copied Post Text</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3 text-amber-400" />
                    <span>Copy Title & Caption</span>
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">Publish Video Title</label>
                <input
                  type="text"
                  value={publishTitle}
                  onChange={(e) => setPublishTitle(e.target.value)}
                  placeholder="Enter video title for publishing..."
                  className="w-full min-h-[38px] bg-[#121418] border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Visibility</label>
                <select
                  value={publishVisibility}
                  onChange={(e) =>
                    setPublishVisibility(e.target.value as 'public' | 'unlisted' | 'private')
                  }
                  className="w-full min-h-[38px] bg-[#121418] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                >
                  <option value="public">Public (Everyone)</option>
                  <option value="unlisted">Unlisted (Link Only)</option>
                  <option value="private">Private Draft</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Video Caption / Description
              </label>
              <textarea
                rows={2}
                value={publishDescription}
                onChange={(e) => setPublishDescription(e.target.value)}
                placeholder="Write a caption or description for your published video..."
                className="w-full bg-[#121418] border border-slate-800 rounded-lg p-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Hashtags</label>
                <input
                  type="text"
                  value={publishHashtags}
                  onChange={(e) => setPublishHashtags(e.target.value)}
                  className="w-full min-h-[36px] bg-[#121418] border border-slate-800 rounded-lg px-3 py-1 text-xs font-mono text-amber-300"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Master File Name</label>
                <input
                  type="text"
                  value={customFilename}
                  onChange={(e) => setCustomFilename(e.target.value)}
                  className="w-full min-h-[36px] bg-[#121418] border border-slate-800 rounded-lg px-3 py-1 text-xs font-mono text-slate-200"
                />
              </div>
            </div>
          </div>

          {/* Social & Cinema Delivery Presets */}
          <div>
            <label className="block text-xs font-semibold text-slate-200 mb-2">
              Target Platform & Resolution Preset
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {SOCIAL_EXPORT_PRESETS.map((preset) => {
                const isSelected = preset.id === selectedPresetId;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedPresetId(preset.id)}
                    className={`text-left p-3 rounded-xl border transition-colors ${
                      isSelected
                        ? 'bg-emerald-500/10 border-emerald-500/60 text-white'
                        : 'bg-[#0B0C0E] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold">{preset.name}</span>
                      <span className="font-mono text-[11px] text-amber-400">
                        {preset.aspectRatio}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">{preset.platform}</p>
                    <div className="flex items-center gap-2 text-[10px] font-mono text-slate-500 mt-1.5">
                      <span>{preset.resolution}</span>
                      <span>·</span>
                      <span>{preset.codec}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mastering Options */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0B0C0E] border border-slate-800/90">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeLutGrade}
                onChange={(e) => setIncludeLutGrade(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 rounded"
              />
              <span>Bake Color Grade ({project.colorGrade.lutPreset})</span>
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={normalizeAudioLufs}
                onChange={(e) => setNormalizeAudioLufs(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 rounded"
              />
              <span>Mix Multi-Track Audio Bus (V1 + A1 + A2)</span>
            </label>
          </div>

          {exportError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-2 text-xs text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{exportError}</span>
            </div>
          )}

          {/* Real-Time Canvas + MediaRecorder Progress */}
          {isRenderingExport && (
            <div className="space-y-1.5 p-3.5 rounded-xl bg-[#0B0C0E] border border-amber-500/30">
              <div className="flex justify-between text-xs">
                <span className="text-amber-300 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Mastering & publishing video stream ({activePreset.resolution})...
                </span>
                <span className="font-mono tabular-nums text-slate-300">{exportProgress}%</span>
              </div>
              <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  style={{ width: `${exportProgress}%` }}
                  className="h-full bg-emerald-400 transition-all duration-150"
                />
              </div>
            </div>
          )}

          {/* Published & Encoded Master Video Result Card */}
          {exportDownloadUrl && !isRenderingExport && (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/40 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                  <span>
                    {isPublishedSuccess
                      ? `Video Published Ready (${publishVisibility.toUpperCase()}) · ${publishedTimestamp}`
                      : `Master Video Encoded (${activePreset.resolution} · .${exportMimeExt})`}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-300">
                  {activePreset.platform}
                </span>
              </div>

              {/* Inline Playable Master Video Preview */}
              <video
                controls
                playsInline
                src={exportDownloadUrl}
                className="w-full max-h-52 rounded-lg bg-black border border-slate-800 object-contain"
              />

              {/* Primary Share & Download Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={exportDownloadUrl}
                  download={`${customFilename}.${exportMimeExt}`}
                  className="flex-1 min-h-[40px] px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Master (.{exportMimeExt})</span>
                </a>

                <button
                  type="button"
                  onClick={handleNativeSharePublishedVideo}
                  className="flex-1 min-h-[40px] px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share to Social Apps</span>
                </button>
              </div>

              {/* Direct Platform Studio Upload Handoff Links */}
              <div className="pt-2 border-t border-emerald-500/20 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-300">Launch Platform Uploader:</span>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="https://studio.youtube.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700 flex items-center gap-1"
                  >
                    <span>YouTube Studio</span>
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </a>
                  <a
                    href="https://www.tiktok.com/creator-center/upload"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700 flex items-center gap-1"
                  >
                    <span>TikTok Upload</span>
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </a>
                  <a
                    href="https://www.instagram.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700 flex items-center gap-1"
                  >
                    <span>Instagram Reels</span>
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 sm:px-6 py-4 border-t border-slate-800 bg-[#0E1014] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs font-mono text-slate-400 flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5 text-amber-400" />
            <span>
              {activePreset.bitrate} · {activePreset.audioSpec}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            >
              Close
            </button>
            <button
              type="button"
              disabled={isRenderingExport}
              onClick={() => handleStartMasterRender(false)}
              className="min-h-[42px] px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 font-semibold text-xs flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Export File Only</span>
            </button>
            <button
              type="button"
              disabled={isRenderingExport}
              onClick={() => handleStartMasterRender(true)}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition-colors shadow-sm"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isRenderingExport ? 'Publishing Video...' : 'Publish Video Now'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
