import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Captions,
  Film,
  Grid,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Scissors,
  Send,
  SkipBack,
  SkipForward,
  Sliders,
  Unlink,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import {
  ColorGradeSettings,
  ProjectWorkspace,
  TimelineClip,
  UIWorkspaceConfig,
} from '../types';
import { sampleRealRgbParade } from '../utils/mediaUtils';

interface ProgramMonitorProps {
  project: ProjectWorkspace;
  currentTime: number;
  isPlaying: boolean;
  isLooping: boolean;
  isMuted: boolean;
  uiConfig: UIWorkspaceConfig;
  isSynthesizingVideo: boolean;
  synthesisStatusText: string;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onStepFrame: (direction: -1 | 1) => void;
  onToggleLoop: () => void;
  onToggleMute: () => void;
  onToggleMuteClip: (clipId: string) => void;
  onDetachAudioFromClip: (clipId: string) => void;
  onChangeClipSpeed: (clipId: string, newSpeed: number) => void;
  onSplitAtPlayhead: () => void;
  onToggleSafeGuides: () => void;
  onToggleScopes: () => void;
  onOpenPromptStudio: () => void;
  onOpenLinkExtractor: () => void;
  onImportMediaFile: (file: File) => void;
  onPublishVideo: () => void;
}

export function formatSmpteTimecode(seconds: number, fps: number): string {
  const safeSec = Math.max(0, seconds);
  const totalFrames = Math.floor(safeSec * fps);
  const ff = totalFrames % fps;
  const totalSeconds = Math.floor(safeSec);
  const ss = totalSeconds % 60;
  const mm = Math.floor(totalSeconds / 60) % 60;
  const hh = Math.floor(totalSeconds / 3600);

  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

export function computeCssFilterFromGrade(grade: ColorGradeSettings, fxActive: boolean): string {
  if (!fxActive) return 'none';
  const brightness = 1 + grade.exposure / 100 + (grade.gainR + grade.gainG + grade.gainB) / 450;
  const contrast = 1 + grade.contrast / 100;
  const saturate = Math.max(0, 1 + grade.saturation / 100);
  const sepia = grade.temperature > 0 ? grade.temperature / 260 : 0;
  const hueRotate = grade.tint * 0.35 - (grade.temperature < 0 ? Math.abs(grade.temperature) * 0.25 : 0);

  return `brightness(${brightness.toFixed(2)}) contrast(${contrast.toFixed(2)}) saturate(${saturate.toFixed(2)}) sepia(${sepia.toFixed(2)}) hue-rotate(${hueRotate.toFixed(1)}deg)`;
}

export const ProgramMonitor: React.FC<ProgramMonitorProps> = ({
  project,
  currentTime,
  isPlaying,
  isLooping,
  isMuted,
  uiConfig,
  isSynthesizingVideo,
  synthesisStatusText,
  onTogglePlay,
  onSeek,
  onStepFrame,
  onToggleLoop,
  onToggleMute,
  onToggleMuteClip,
  onDetachAudioFromClip,
  onChangeClipSpeed,
  onSplitAtPlayhead,
  onToggleSafeGuides,
  onToggleScopes,
  onOpenPromptStudio,
  onOpenLinkExtractor,
  onImportMediaFile,
  onPublishVideo,
}) => {
  const [isFullscreen, setIsFullscreen] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const v1Track = project.tracks.find((t) => t.id === 'V1');
  const v2Track = project.tracks.find((t) => t.id === 'V2');
  const fxTrack = project.tracks.find((t) => t.id === 'FX1');

  const activePrimaryClip: TimelineClip | undefined = useMemo(() => {
    if (v1Track?.muted) return undefined;
    return project.clips.find(
      (c) =>
        c.trackId === 'V1' &&
        currentTime >= c.startTime &&
        currentTime < c.startTime + c.duration
    );
  }, [project.clips, currentTime, v1Track?.muted]);

  const activeOverlayClip: TimelineClip | undefined = useMemo(() => {
    if (v2Track?.muted) return undefined;
    return project.clips.find(
      (c) =>
        c.trackId === 'V2' &&
        currentTime >= c.startTime &&
        currentTime < c.startTime + c.duration
    );
  }, [project.clips, currentTime, v2Track?.muted]);

  const isColorGradeActive = useMemo(() => {
    if (fxTrack?.muted) return false;
    const hasLutNode = project.clips.some(
      (c) =>
        c.trackId === 'FX1' &&
        currentTime >= c.startTime &&
        currentTime < c.startTime + c.duration
    );
    return hasLutNode || project.clips.filter((c) => c.trackId === 'FX1').length === 0;
  }, [project.clips, currentTime, fxTrack?.muted]);

  // Sync HTML5 <video> element when active clip has a real videoUrl (including slow/fast motionSpeed and cut mediaOffset)
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !activePrimaryClip?.videoUrl) return;
    const speed = Math.max(0.25, Math.min(4, activePrimaryClip.motionSpeed || 1));
    if (vid.playbackRate !== speed) {
      vid.playbackRate = speed;
    }
    const baseOffset = activePrimaryClip.mediaOffset || 0;
    const clipLocalTime =
      baseOffset + Math.max(0, currentTime - activePrimaryClip.startTime) * speed;
    const maxVidDur = Math.max(
      0.5,
      vid.duration || activePrimaryClip.sourceDuration || activePrimaryClip.duration || 5
    );
    const targetTime = clipLocalTime % maxVidDur;
    if (Math.abs(vid.currentTime - targetTime) > 0.35) {
      vid.currentTime = targetTime;
    }
    if (isPlaying && vid.paused) {
      vid.play().catch(() => {});
    } else if (!isPlaying && !vid.paused) {
      vid.pause();
    }
  }, [activePrimaryClip, currentTime, isPlaying]);

  // Real pixel-sampled RGB Parade scope analysis derived via useMemo (prevents infinite re-render loops)
  const scopeBars = useMemo(() => {
    if (!uiConfig.showScopesOverlay) {
      return Array.from({ length: 24 }, () => ({ rHeight: 2, gHeight: 2, bHeight: 2 }));
    }
    const sourceEl = activePrimaryClip?.videoUrl ? videoRef.current : activePrimaryClip?.thumbnailUrl ? imgRef.current : null;
    return sampleRealRgbParade(sourceEl, project.colorGrade, isColorGradeActive, 24);
  }, [
    uiConfig.showScopesOverlay,
    activePrimaryClip?.id,
    activePrimaryClip?.videoUrl,
    activePrimaryClip?.thumbnailUrl,
    project.colorGrade,
    isColorGradeActive,
  ]);

  const motionTransform = useMemo(() => {
    if (!activePrimaryClip) return 'scale(1) translate3d(0px, 0px, 0px)';
    const elapsed = Math.max(0, currentTime - activePrimaryClip.startTime);
    const progress =
      Math.min(1, elapsed / Math.max(0.1, activePrimaryClip.duration)) *
      activePrimaryClip.motionSpeed;

    switch (activePrimaryClip.cameraMotion) {
      case 'dolly-in': {
        const scale = 1 + progress * 0.16;
        return `scale(${scale.toFixed(4)}) translate3d(0px, ${(-progress * 8).toFixed(1)}px, 0px)`;
      }
      case 'dolly-out': {
        const scale = Math.max(1.0, 1.18 - progress * 0.16);
        return `scale(${scale.toFixed(4)}) translate3d(0px, 0px, 0px)`;
      }
      case 'pan-right': {
        const tx = -24 + progress * 48;
        return `scale(1.12) translate3d(${tx.toFixed(1)}px, 0px, 0px)`;
      }
      case 'pan-left': {
        const tx = 24 - progress * 48;
        return `scale(1.12) translate3d(${tx.toFixed(1)}px, 0px, 0px)`;
      }
      case 'crane-up': {
        const ty = 20 - progress * 40;
        return `scale(1.1) translate3d(0px, ${ty.toFixed(1)}px, 0px)`;
      }
      case 'orbital-track': {
        const angle = progress * 1.4 - 0.7;
        const tx = Math.sin(progress * Math.PI) * 18;
        return `scale(1.14) translate3d(${tx.toFixed(1)}px, 0px, 0px) rotate(${angle.toFixed(2)}deg)`;
      }
      case 'handheld-cinema': {
        const swayX = Math.sin(currentTime * 3.8) * 6;
        const swayY = Math.cos(currentTime * 5.1) * 4;
        const microRoll = Math.sin(currentTime * 2.4) * 0.6;
        return `scale(1.08) translate3d(${swayX.toFixed(1)}px, ${swayY.toFixed(1)}px, 0px) rotate(${microRoll.toFixed(2)}deg)`;
      }
      case 'static-lock':
      default:
        return 'scale(1.0) translate3d(0px, 0px, 0px)';
    }
  }, [activePrimaryClip, currentTime]);

  const cssFilter = useMemo(
    () => computeCssFilterFromGrade(project.colorGrade, isColorGradeActive),
    [project.colorGrade, isColorGradeActive]
  );

  const colorWheelOverlayStyle = useMemo(() => {
    if (!isColorGradeActive) return { background: 'transparent' };
    const { liftR, liftG, liftB, gammaR, gammaG, gammaB, gainR, gainG, gainB, temperature } =
      project.colorGrade;
    const hasOffset =
      liftR !== 0 ||
      liftG !== 0 ||
      liftB !== 0 ||
      gammaR !== 0 ||
      gammaG !== 0 ||
      gammaB !== 0 ||
      gainR !== 0 ||
      gainG !== 0 ||
      gainB !== 0 ||
      temperature !== 0 ||
      project.colorGrade.vignette > 0;
    if (!hasOffset) return { background: 'transparent' };

    const r = Math.min(255, Math.max(0, 128 + (liftR + gammaR + gainR) * 1.6 + temperature * 0.8));
    const g = Math.min(255, Math.max(0, 128 + (liftG + gammaG + gainG) * 1.6));
    const b = Math.min(255, Math.max(0, 128 + (liftB + gammaB + gainB) * 1.6 - temperature * 0.8));
    return {
      background: `radial-gradient(circle at 50% 45%, rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, 0.14), rgba(0, 0, 0, ${(project.colorGrade.vignette / 135).toFixed(2)}))`,
    };
  }, [project.colorGrade, isColorGradeActive]);

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const aspectContainerClass = useMemo(() => {
    switch (project.aspectRatio) {
      case '9:16':
        return 'aspect-[9/16] h-full max-h-[260px] sm:max-h-[360px]';
      case '1:1':
        return 'aspect-square h-full max-h-[260px] sm:max-h-[360px]';
      case '21:9':
        return 'aspect-[21/9] w-full max-w-[760px]';
      case '4:5':
        return 'aspect-[4/5] h-full max-h-[260px] sm:max-h-[360px]';
      case '16:9':
      default:
        return 'aspect-video w-full max-w-[660px] max-h-[250px] sm:max-h-[380px]';
    }
  }, [project.aspectRatio]);

  return (
    <div
      ref={containerRef}
      className="flex flex-col h-full bg-[#0B0C0E] border-b lg:border-r border-slate-800/80 select-none overflow-hidden"
    >
      {/* Monitor Top Utility Bar */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-800/80 bg-[#121418] text-xs shrink-0">
        <div className="flex items-center gap-2 text-slate-400 min-w-0">
          <span className="font-semibold text-slate-200 tracking-tight truncate">Program Monitor</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-slate-300">{project.aspectRatio}</span>
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <span className="font-mono tabular-nums uppercase text-slate-300 hidden sm:inline">
            {project.resolution}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-slate-300">{project.fps}fps</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,image/*,audio/*"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImportMediaFile(file);
              e.target.value = '';
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={onOpenLinkExtractor}
            title="Paste Video Link & Extract Captions / Script"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium text-amber-300 hover:text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 transition-colors whitespace-nowrap shrink-0"
          >
            <Captions className="w-3.5 h-3.5 text-amber-400" />
            <span>Link & CC</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Import Local Video, Image, or Audio File"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium text-slate-300 hover:text-white bg-slate-800/70 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline">Upload</span>
          </button>

          <button
            type="button"
            onClick={onToggleSafeGuides}
            title="Toggle Action & Title Safe Guides"
            className={`hidden sm:flex items-center gap-1 px-2 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              uiConfig.showSafeGuides
                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Guides</span>
          </button>

          <button
            type="button"
            onClick={onToggleScopes}
            title="Toggle Live RGB Parade Scope"
            className={`hidden sm:flex items-center gap-1 px-2 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              uiConfig.showScopesOverlay
                ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Scopes</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            title="Fullscreen Program Viewport"
            className="p-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Main Optical Canvas Area */}
      <div className="relative flex-1 flex items-center justify-center p-2 sm:p-4 bg-[#08090B] overflow-hidden min-h-[180px]">
        <div
          className={`relative ${aspectContainerClass} bg-[#0D0F13] border border-slate-800/90 shadow-2xl overflow-hidden flex items-center justify-center`}
        >
          {activePrimaryClip ? (
            activePrimaryClip.videoUrl ? (
              <video
                ref={videoRef}
                src={activePrimaryClip.videoUrl}
                muted={Boolean(
                  isMuted ||
                    v1Track?.muted ||
                    activePrimaryClip.muted ||
                    activePrimaryClip.audioDetached
                )}
                playsInline
                loop
                style={{
                  filter: cssFilter,
                  transform: motionTransform,
                }}
                className="w-full h-full object-cover transition-transform duration-75 ease-linear"
              />
            ) : (
              <img
                ref={imgRef}
                src={activePrimaryClip.thumbnailUrl}
                alt={activePrimaryClip.title}
                referrerPolicy="no-referrer"
                crossOrigin="anonymous"
                style={{
                  filter: cssFilter,
                  transform: motionTransform,
                }}
                className="w-full h-full object-cover transition-transform duration-75 ease-linear will-change-transform"
              />
            )
          ) : (
            <div className="flex flex-col items-center justify-center text-center p-4 sm:p-6 text-slate-400 max-w-md">
              <Film className="w-7 h-7 mb-2 text-slate-600" />
              <p className="text-xs sm:text-sm font-semibold text-slate-200">
                Create with AI, Paste a Video Link, or Upload Media
              </p>
              <p className="text-[11px] text-slate-400 mt-1 mb-3">
                Generate AI videos from text, paste any video URL to extract captions & script, or import a file.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onOpenPromptStudio}
                  className="min-h-[38px] px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition-colors"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>AI Video Prompt</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenLinkExtractor}
                  className="min-h-[38px] px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 font-medium text-xs flex items-center gap-1.5 transition-colors"
                >
                  <Captions className="w-3.5 h-3.5" />
                  <span>Paste Link & Extract CC</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[38px] px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-xs flex items-center gap-1.5 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Upload File</span>
                </button>
              </div>
            </div>
          )}

          {/* 3-Way Color Wheel & Vignette Optical Layer */}
          {activePrimaryClip && (
            <div
              className="absolute inset-0 pointer-events-none mix-blend-soft-light"
              style={colorWheelOverlayStyle}
            />
          )}

          {/* Halation Highlight Glow Layer */}
          {activePrimaryClip && isColorGradeActive && project.colorGrade.halation > 10 && (
            <div
              className="absolute inset-0 pointer-events-none mix-blend-screen"
              style={{
                boxShadow: `inset 0 0 ${project.colorGrade.halation * 1.4}px rgba(245, 158, 11, ${(
                  project.colorGrade.halation / 350
                ).toFixed(3)})`,
              }}
            />
          )}

          {/* 35mm Film Grain Texture Overlay */}
          {activePrimaryClip && isColorGradeActive && project.colorGrade.filmGrain > 0 && (
            <div
              className="absolute inset-0 pointer-events-none mix-blend-overlay"
              style={{
                opacity: Math.min(0.42, project.colorGrade.filmGrain / 190),
                backgroundImage: `radial-gradient(rgba(255,255,255,0.22) 1px, transparent 0)`,
                backgroundSize: '3px 3px',
              }}
            />
          )}

          {/* V2 Track: Title & Lower-Third Graphic Overlay */}
          {activeOverlayClip && (
            <div className="absolute inset-0 pointer-events-none flex flex-col justify-end p-4 sm:p-6 bg-gradient-to-t from-black/75 via-black/20 to-transparent">
              <div className="max-w-lg">
                <p className="font-mono text-[10px] tracking-[0.2em] uppercase text-amber-400/90 mb-0.5">
                  {activeOverlayClip.overlaySubtext}
                </p>
                <h2 className="font-display text-lg sm:text-2xl font-bold tracking-tight text-white drop-shadow-sm">
                  {activeOverlayClip.overlayText || activeOverlayClip.title}
                </h2>
              </div>
            </div>
          )}

          {/* Safe Area & Rule of Thirds Broadcast Guides */}
          {uiConfig.showSafeGuides && (
            <div className="absolute inset-0 pointer-events-none">
              <div className="absolute inset-[5%] border border-cyan-400/25" />
              <div className="absolute inset-[10%] border border-dashed border-amber-400/30" />
              <div className="absolute inset-y-0 left-1/3 w-px bg-white/10" />
              <div className="absolute inset-y-0 left-2/3 w-px bg-white/10" />
              <div className="absolute inset-x-0 top-1/3 h-px bg-white/10" />
              <div className="absolute inset-x-0 top-2/3 h-px bg-white/10" />
            </div>
          )}

          {/* Top-Left Camera, Speed & Video Audio Quick Actions Overlay */}
          {activePrimaryClip && (
            <div className="absolute top-2 left-2.5 flex flex-wrap items-center gap-1.5 z-10">
              <div className="pointer-events-none flex items-center gap-1.5 text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-200/90 bg-black/65 backdrop-blur-xs px-2 py-1 rounded">
                <Camera className="w-3 h-3 text-amber-400 shrink-0" />
                <span className="truncate max-w-[95px] sm:max-w-[180px]">
                  {activePrimaryClip.title}
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  const speeds = [0.25, 0.5, 1, 1.5, 2, 4];
                  const curIdx = speeds.findIndex(
                    (s) => Math.abs(s - (activePrimaryClip.motionSpeed || 1)) < 0.05
                  );
                  const nextSpeed = speeds[(curIdx + 1) % speeds.length];
                  onChangeClipSpeed(activePrimaryClip.id, nextSpeed);
                }}
                title="Tap to cycle Clip Speed (Slow 0.25x / 0.5x · Normal 1x · Fast 1.5x / 2x / 4x)"
                className="flex items-center gap-1 px-2 py-1 rounded text-[10px] sm:text-[11px] font-mono font-semibold bg-black/75 text-cyan-300 hover:bg-black/95 border border-cyan-500/35 backdrop-blur-xs transition-colors"
              >
                <span>{activePrimaryClip.motionSpeed || 1}x Speed</span>
              </button>

              {activePrimaryClip.videoUrl && (
                <>
                  <button
                    type="button"
                    onClick={() => onToggleMuteClip(activePrimaryClip.id)}
                    title={
                      activePrimaryClip.muted
                        ? 'Unmute Video Clip Audio'
                        : 'Mute Video Clip Audio'
                    }
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] sm:text-[11px] font-medium backdrop-blur-xs transition-colors ${
                      activePrimaryClip.muted
                        ? 'bg-rose-500/85 text-white'
                        : 'bg-black/70 text-slate-200 hover:bg-black/90 hover:text-white border border-white/15'
                    }`}
                  >
                    {activePrimaryClip.muted ? (
                      <>
                        <VolumeX className="w-3 h-3" />
                        <span>Muted</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3 h-3 text-emerald-400" />
                        <span>Mute</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onDetachAudioFromClip(activePrimaryClip.id)}
                    title="Detach Audio from Video to Audio Track A1"
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] sm:text-[11px] font-medium backdrop-blur-xs transition-colors ${
                      activePrimaryClip.audioDetached
                        ? 'bg-emerald-500/80 text-slate-950 font-semibold'
                        : 'bg-black/70 text-amber-300 hover:bg-black/90 border border-amber-500/35'
                    }`}
                  >
                    <Unlink className="w-3 h-3" />
                    <span>
                      {activePrimaryClip.audioDetached ? 'Detached' : 'Detach Sound'}
                    </span>
                  </button>
                </>
              )}
            </div>
          )}

          {/* Real Pixel-Sampled RGB Parade Scope Overlay */}
          {uiConfig.showScopesOverlay && (
            <div className="hidden sm:block absolute top-2 right-2.5 w-36 sm:w-44 bg-[#0B0C0E]/90 backdrop-blur-md border border-slate-700/80 rounded p-2 pointer-events-none">
              <div className="flex items-center justify-between text-[9px] font-mono text-slate-400 mb-1">
                <span>RGB PARADE</span>
                <span className="text-cyan-400 truncate max-w-[75px]">
                  {activePrimaryClip ? project.colorGrade.lutPreset.slice(0, 12) : '0 IRE'}
                </span>
              </div>
              <div className="h-12 sm:h-14 flex items-end gap-0.5 border-b border-t border-slate-800 py-0.5">
                {scopeBars.map((bar, idx) => (
                  <div key={idx} className="flex-1 flex flex-col justify-end h-full gap-[1px]">
                    <div
                      style={{ height: `${bar.rHeight}%` }}
                      className="w-full bg-rose-500/80 rounded-t-[1px]"
                    />
                    <div
                      style={{ height: `${bar.gHeight}%` }}
                      className="w-full bg-emerald-400/80 rounded-t-[1px]"
                    />
                    <div
                      style={{ height: `${bar.bHeight}%` }}
                      className="w-full bg-sky-400/80 rounded-t-[1px]"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* AI Synthesis Progress Overlay */}
          {isSynthesizingVideo && (
            <div className="absolute inset-0 bg-black/80 backdrop-blur-xs flex flex-col items-center justify-center p-4 text-center z-20">
              <div className="w-9 h-9 rounded-full border-2 border-amber-500/30 border-t-amber-400 animate-spin mb-2.5" />
              <p className="text-xs sm:text-sm font-semibold text-white">{synthesisStatusText}</p>
              <p className="text-[11px] text-slate-400 mt-1 max-w-xs">
                Communicating with server-side Gemini API...
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Click-Anywhere Quick Scrubber Bar */}
      <div
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          onSeek(ratio * project.durationSeconds);
        }}
        onTouchStart={(e) => {
          const touch = e.touches[0];
          if (!touch) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (touch.clientX - rect.left) / rect.width));
          onSeek(ratio * project.durationSeconds);
        }}
        onTouchMove={(e) => {
          const touch = e.touches[0];
          if (!touch) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (touch.clientX - rect.left) / rect.width));
          onSeek(ratio * project.durationSeconds);
        }}
        title="Click or drag anywhere to jump playhead"
        className="h-4 bg-[#0E1014] border-t border-slate-800/80 px-3 flex items-center cursor-pointer group touch-none shrink-0"
      >
        <div className="relative w-full h-1.5 bg-slate-800 rounded-full overflow-visible">
          <div
            style={{
              width: `${Math.min(
                100,
                Math.max(0, (currentTime / Math.max(1, project.durationSeconds)) * 100)
              )}%`,
            }}
            className="h-full bg-amber-400 rounded-full"
          />
          <div
            style={{
              left: `${Math.min(
                100,
                Math.max(0, (currentTime / Math.max(1, project.durationSeconds)) * 100)
              )}%`,
            }}
            className="absolute top-1/2 -translate-y-1/2 -ml-2 w-3.5 h-3.5 rounded-full bg-amber-400 border-2 border-[#0B0C0E] shadow-md"
          />
        </div>
      </div>

      {/* Bottom Transport Deck & SMPTE Timecode Readout (Touch-Optimized Hitboxes) */}
      <div className="px-2.5 sm:px-3 py-1.5 bg-[#121418] border-t border-slate-800/80 flex items-center justify-between gap-1.5 shrink-0">
        {/* Left: SMPTE Timecode */}
        <div className="flex items-center gap-1.5">
          <div className="px-2 py-1 bg-[#0B0C0E] border border-slate-800 rounded font-mono text-[11px] sm:text-xs font-semibold tabular-nums text-amber-400 tracking-wider">
            {formatSmpteTimecode(currentTime, project.fps)}
          </div>
          <span className="hidden md:inline text-xs font-mono tabular-nums text-slate-500">
            / {formatSmpteTimecode(project.durationSeconds, project.fps)}
          </span>
        </div>

        {/* Center: Touch-Friendly Transport Controls */}
        <div className="flex items-center gap-0.5 sm:gap-1">
          <button
            type="button"
            onClick={() => onSeek(0)}
            title="Return to Start"
            className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onStepFrame(-1)}
            title="Step Backward 1 Frame"
            className="hidden sm:flex min-w-[34px] min-h-[34px] items-center justify-center px-1.5 rounded text-xs font-mono text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
          >
            -1F
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            title={isPlaying ? 'Pause Playback' : 'Play Timeline'}
            className="min-w-[38px] min-h-[38px] sm:w-9 sm:h-9 flex items-center justify-center rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold transition-colors shadow-sm"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onStepFrame(1)}
            title="Step Forward 1 Frame"
            className="hidden sm:flex min-w-[34px] min-h-[34px] items-center justify-center px-1.5 rounded text-xs font-mono text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
          >
            +1F
          </button>

          <button
            type="button"
            onClick={() => onSeek(project.durationSeconds)}
            title="Jump to End"
            className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right: Split, Loop, Mute, Publish */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onSplitAtPlayhead}
            title="Razor Split Active Clip at Playhead"
            className="min-h-[34px] flex items-center gap-1 px-2 py-1 rounded bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Scissors className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden md:inline">Split</span>
          </button>

          <button
            type="button"
            onClick={onToggleLoop}
            title="Toggle Loop Playback"
            className={`min-w-[34px] min-h-[34px] flex items-center justify-center rounded transition-colors ${
              isLooping
                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? 'Unmute Monitor Audio' : 'Mute Monitor Audio'}
            className={`min-w-[34px] min-h-[34px] flex items-center justify-center rounded transition-colors ${
              isMuted
                ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>

          {project.clips.length > 0 && (
            <button
              type="button"
              onClick={onPublishVideo}
              title="Finish Editing & Publish Video"
              className="min-h-[34px] flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <Send className="w-3 h-3" />
              <span>Publish</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
