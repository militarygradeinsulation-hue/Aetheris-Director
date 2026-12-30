import React, { useRef, useState } from 'react';
import {
  Copy,
  Gauge,
  Lock,
  Maximize2,
  Palette,
  Scissors,
  Send,
  Sparkles,
  Trash2,
  Type as TypeIcon,
  Unlink,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ProjectWorkspace,
  TimelineClip,
  TimelineTrack,
  UIWorkspaceConfig,
} from '../types';
import { formatSmpteTimecode } from './ProgramMonitor';

interface MultiTrackTimelineProps {
  project: ProjectWorkspace;
  currentTime: number;
  selectedClipId: string | null;
  uiConfig: UIWorkspaceConfig;
  onSeek: (time: number) => void;
  onSelectClip: (clipId: string | null) => void;
  onUpdateTrack: (trackId: TimelineTrack['id'], updates: Partial<TimelineTrack>) => void;
  onUpdateClip: (clipId: string, updates: Partial<TimelineClip>) => void;
  onChangeClipSpeed: (clipId: string, speed: number) => void;
  onSplitAtPlayhead: () => void;
  onToggleMuteSelectedClip: () => void;
  onDetachAudioFromSelectedClip: () => void;
  onDuplicateSelectedClip: () => void;
  onDeleteSelectedClip: () => void;
  onAddTitleClipAtPlayhead: () => void;
  onAddLutNodeAtPlayhead: () => void;
  onChangeTimelineDensity: (density: UIWorkspaceConfig['timelineDensity']) => void;
  onPublishVideo: () => void;
}

const SPEED_OPTIONS = [
  { value: 0.25, label: '0.25x Slow' },
  { value: 0.5, label: '0.5x Slow' },
  { value: 0.75, label: '0.75x' },
  { value: 1, label: '1x Normal' },
  { value: 1.25, label: '1.25x' },
  { value: 1.5, label: '1.5x Fast' },
  { value: 2, label: '2x Fast' },
  { value: 4, label: '4x Hyper' },
];

export const MultiTrackTimeline: React.FC<MultiTrackTimelineProps> = ({
  project,
  currentTime,
  selectedClipId,
  uiConfig,
  onSeek,
  onSelectClip,
  onUpdateTrack,
  onUpdateClip,
  onChangeClipSpeed,
  onSplitAtPlayhead,
  onToggleMuteSelectedClip,
  onDetachAudioFromSelectedClip,
  onDuplicateSelectedClip,
  onDeleteSelectedClip,
  onAddTitleClipAtPlayhead,
  onAddLutNodeAtPlayhead,
  onChangeTimelineDensity,
  onPublishVideo,
}) => {
  const [pixelsPerSecond, setPixelsPerSecond] = useState(44);
  const rulerRef = useRef<HTMLDivElement>(null);

  // Dragging clip position vs. Dragging clip right/left edge to expand/trim
  const [draggingClipId, setDraggingClipId] = useState<string | null>(null);
  const [dragOffsetSec, setDragOffsetSec] = useState<number>(0);

  const [resizingClip, setResizingClip] = useState<{
    clipId: string;
    edge: 'right' | 'left';
    initialStartX: number;
    initialStartTime: number;
    initialDuration: number;
    initialMediaOffset: number;
  } | null>(null);

  const [isScrubbingRuler, setIsScrubbingRuler] = useState<boolean>(false);

  const selectedClip = project.clips.find((c) => c.id === selectedClipId);

  const maxClipEndSec = project.clips.reduce(
    (max, c) => Math.max(max, c.startTime + c.duration),
    project.durationSeconds
  );
  const timelineSpanSeconds = Math.max(project.durationSeconds, Math.ceil(maxClipEndSec)) + 6;
  const totalTimelineWidth = Math.max(560, timelineSpanSeconds * pixelsPerSecond);

  const seekFromClientX = (clientX: number) => {
    if (!rulerRef.current) return;
    const rect = rulerRef.current.getBoundingClientRect();
    const clickX = clientX - rect.left;
    const newTime = Math.max(0, Math.min(project.durationSeconds, clickX / pixelsPerSecond));
    onSeek(Number(newTime.toFixed(2)));
  };

  const handlePointerOrMouseMove = (clientX: number) => {
    if (isScrubbingRuler) {
      seekFromClientX(clientX);
      return;
    }

    if (resizingClip) {
      const clip = project.clips.find((c) => c.id === resizingClip.clipId);
      if (!clip) return;
      const track = project.tracks.find((t) => t.id === clip.trackId);
      if (track?.locked) return;

      const deltaSec = (clientX - resizingClip.initialStartX) / pixelsPerSecond;

      if (resizingClip.edge === 'right') {
        // Grabbing the right end of a video, image, or music clip to expand or trim it
        const newDuration = Math.max(
          0.5,
          Math.round((resizingClip.initialDuration + deltaSec) * 4) / 4
        );
        onUpdateClip(resizingClip.clipId, { duration: newDuration });
      } else {
        // Grabbing the left start edge of a clip (e.g., to restore an earlier cut start)
        const maxShiftRight = resizingClip.initialDuration - 0.5;
        const clampedDelta = Math.max(
          -resizingClip.initialStartTime,
          Math.min(maxShiftRight, Math.round(deltaSec * 4) / 4)
        );
        const newStart = Math.max(0, Number((resizingClip.initialStartTime + clampedDelta).toFixed(2)));
        const newDur = Math.max(0.5, Number((resizingClip.initialDuration - clampedDelta).toFixed(2)));
        const newOffset = Math.max(0, Number((resizingClip.initialMediaOffset + clampedDelta).toFixed(2)));
        onUpdateClip(resizingClip.clipId, {
          startTime: newStart,
          duration: newDur,
          mediaOffset: newOffset,
        });
      }
      return;
    }

    if (draggingClipId && rulerRef.current) {
      const clip = project.clips.find((c) => c.id === draggingClipId);
      if (!clip) return;
      const track = project.tracks.find((t) => t.id === clip.trackId);
      if (track?.locked) return;

      const rect = rulerRef.current.getBoundingClientRect();
      const mouseSec = (clientX - rect.left) / pixelsPerSecond;
      const snappedStart = Math.max(0, Math.round((mouseSec - dragOffsetSec) * 4) / 4);
      onUpdateClip(draggingClipId, { startTime: snappedStart });
    }
  };

  const handleTrackMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    handlePointerOrMouseMove(e.clientX);
  };

  const handleTrackTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (touch && (isScrubbingRuler || resizingClip || draggingClipId)) {
      handlePointerOrMouseMove(touch.clientX);
    }
  };

  const handleTrackInteractionEnd = () => {
    if (draggingClipId) setDraggingClipId(null);
    if (resizingClip) setResizingClip(null);
    if (isScrubbingRuler) setIsScrubbingRuler(false);
  };

  const handleExpandSelectedClipBy = (extraSeconds: number) => {
    const target =
      selectedClip ||
      project.clips.find(
        (c) =>
          c.trackId === 'V1' &&
          currentTime >= c.startTime &&
          currentTime < c.startTime + c.duration
      );
    if (!target) return;
    const nextDur = Math.max(0.5, Number((target.duration + extraSeconds).toFixed(2)));
    onUpdateClip(target.id, { duration: nextDur });
  };

  const rowHeightMultiplier =
    uiConfig.timelineDensity === 'compact'
      ? 0.78
      : uiConfig.timelineDensity === 'expanded'
      ? 1.2
      : 1.0;

  const secondsMarks = Array.from({ length: timelineSpanSeconds }, (_, i) => i);

  return (
    <section
      onMouseUp={handleTrackInteractionEnd}
      onMouseLeave={handleTrackInteractionEnd}
      onTouchEnd={handleTrackInteractionEnd}
      className="flex flex-col bg-[#0E1014] border-t border-slate-800/90 select-none overflow-hidden shrink-0"
    >
      {/* NLE Timeline Action Toolbar (Touch-Optimized Horizontal Pill Bar) */}
      <div className="flex items-center justify-between gap-2 px-2.5 sm:px-4 py-1.5 bg-[#121418] border-b border-slate-800/80 text-xs overflow-x-auto no-scrollbar">
        {/* Left: Track Edit, Speed, Expand & Audio Tools */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onSplitAtPlayhead}
            title="Razor Split Clip at Playhead"
            className="min-h-[34px] flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800/90 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <Scissors className="w-3.5 h-3.5 text-amber-400" />
            <span>Split</span>
          </button>

          {/* Slow / Fast Speed Selector */}
          <div className="flex items-center gap-1 bg-slate-800/90 border border-slate-700/80 rounded-md px-2 min-h-[34px] shrink-0">
            <Gauge className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <select
              value={selectedClip?.motionSpeed || 1}
              onChange={(e) => {
                const newSpeed = Number(e.target.value);
                const targetId =
                  selectedClipId ||
                  project.clips.find(
                    (c) =>
                      c.trackId === 'V1' &&
                      currentTime >= c.startTime &&
                      currentTime < c.startTime + c.duration
                  )?.id;
                if (targetId) {
                  onChangeClipSpeed(targetId, newSpeed);
                }
              }}
              aria-label="Clip Playback Speed"
              className="bg-transparent text-xs font-mono font-medium text-cyan-200 focus:outline-none cursor-pointer pr-1"
            >
              {SPEED_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-[#121418] text-slate-200">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* 1-Tap Expand / Restore Cut Clip Duration */}
          <button
            type="button"
            onClick={() => handleExpandSelectedClipBy(2)}
            title="Expand Selected Video, Image, or Music Clip (+2s) or Drag Clip End Handle"
            className="min-h-[34px] flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800/90 hover:bg-slate-700 text-emerald-300 transition-colors whitespace-nowrap shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Expand +2s</span>
          </button>

          <button
            type="button"
            onClick={onToggleMuteSelectedClip}
            title="Mute or Unmute Selected Video/Audio Clip"
            className="min-h-[34px] flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800/90 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            {selectedClip?.muted ? (
              <>
                <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                <span>Unmute</span>
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Mute</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onDetachAudioFromSelectedClip}
            title="Detach Sound from Video onto Audio Track A1"
            className="min-h-[34px] flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800/90 hover:bg-slate-700 text-amber-300 transition-colors whitespace-nowrap shrink-0"
          >
            <Unlink className="w-3.5 h-3.5 text-amber-400" />
            <span>Detach Sound</span>
          </button>

          <button
            type="button"
            onClick={onAddTitleClipAtPlayhead}
            className="min-h-[34px] flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800/90 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <TypeIcon className="w-3.5 h-3.5 text-cyan-400" />
            <span>+ Title</span>
          </button>

          <button
            type="button"
            onClick={onAddLutNodeAtPlayhead}
            className="hidden sm:flex min-h-[34px] items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800/90 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <Palette className="w-3.5 h-3.5 text-purple-400" />
            <span>+ LUT</span>
          </button>

          <button
            type="button"
            disabled={!selectedClipId}
            onClick={onDuplicateSelectedClip}
            className="min-h-[34px] flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800/90 hover:bg-slate-700 disabled:opacity-40 text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <Copy className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden md:inline">Duplicate</span>
          </button>

          <button
            type="button"
            disabled={!selectedClipId}
            onClick={onDeleteSelectedClip}
            className="min-h-[34px] flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800/90 hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-40 text-slate-300 transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Delete</span>
          </button>
        </div>

        {/* Right: Zoom Scale & Publish Video Button */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden xl:flex items-center gap-1 bg-[#090A0D] p-0.5 rounded border border-slate-800">
            {(['compact', 'standard', 'expanded'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onChangeTimelineDensity(d)}
                className={`px-2 py-0.5 rounded text-[11px] capitalize transition-colors ${
                  uiConfig.timelineDensity === d
                    ? 'bg-slate-800 text-amber-300 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {d}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPixelsPerSecond((p) => Math.max(20, p - 8))}
              title="Zoom Out Timeline"
              className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={20}
              max={90}
              value={pixelsPerSecond}
              onChange={(e) => setPixelsPerSecond(Number(e.target.value))}
              className="hidden sm:block w-16 h-1.5 bg-slate-800 rounded cursor-pointer accent-amber-500"
            />
            <button
              type="button"
              onClick={() => setPixelsPerSecond((p) => Math.min(90, p + 8))}
              title="Zoom In Timeline"
              className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onPublishVideo}
            title="Finish Editing & Publish Video"
            className="min-h-[34px] flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Publish Video</span>
          </button>
        </div>
      </div>

      {/* Main Scrollable Track Matrix */}
      <div className="flex flex-1 overflow-x-auto overflow-y-auto max-h-52 sm:max-h-64">
        {/* Left Sticky Track Header Column (Compact on Mobile so Tracks Have Maximum Width) */}
        <div className="w-20 sm:w-48 shrink-0 bg-[#121418] border-r border-slate-800/90 z-10 sticky left-0">
          <div className="h-8 px-1.5 sm:px-3 border-b border-slate-800/90 flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400 bg-[#0B0C0E]">
            <span className="truncate text-amber-400 font-semibold">
              {formatSmpteTimecode(currentTime, project.fps)}
            </span>
          </div>

          {project.tracks.map((track) => {
            const rowHeight = Math.round(track.heightPx * rowHeightMultiplier);
            return (
              <div
                key={track.id}
                style={{ height: `${rowHeight}px` }}
                className="px-1.5 sm:px-3 border-b border-slate-800/70 flex items-center justify-between gap-1 bg-[#121418]"
              >
                <div className="min-w-0">
                  <div className="text-[11px] sm:text-xs font-semibold text-slate-200 truncate">
                    <span className="sm:hidden">{track.id}</span>
                    <span className="hidden sm:inline">{track.label}</span>
                  </div>
                </div>

                {/* Track Mute / Solo / Lock Controls */}
                <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onUpdateTrack(track.id, { muted: !track.muted })}
                    title="Mute Track"
                    className={`w-5 h-5 rounded text-[9px] sm:text-[10px] font-mono font-semibold transition-colors ${
                      track.muted
                        ? 'bg-rose-500/25 text-rose-300 border border-rose-500/40'
                        : 'bg-slate-800/90 text-slate-400 hover:text-white'
                    }`}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateTrack(track.id, { solo: !track.solo })}
                    title="Solo Track"
                    className={`hidden sm:flex w-5 h-5 items-center justify-center rounded text-[10px] font-mono font-semibold transition-colors ${
                      track.solo
                        ? 'bg-amber-500/25 text-amber-300 border border-amber-500/40'
                        : 'bg-slate-800/90 text-slate-400 hover:text-white'
                    }`}
                  >
                    S
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateTrack(track.id, { locked: !track.locked })}
                    title={track.locked ? 'Unlock Track' : 'Lock Track'}
                    className={`w-5 h-5 rounded flex items-center justify-center transition-colors ${
                      track.locked
                        ? 'bg-cyan-500/25 text-cyan-300 border border-cyan-500/40'
                        : 'bg-slate-800/90 text-slate-400 hover:text-white'
                    }`}
                  >
                    {track.locked ? (
                      <Lock className="w-2.5 h-2.5" />
                    ) : (
                      <Unlock className="w-2.5 h-2.5" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Timeline Canvas & Playhead */}
        <div
          ref={rulerRef}
          style={{ width: `${totalTimelineWidth}px` }}
          onMouseMove={handleTrackMouseMove}
          onTouchMove={handleTrackTouchMove}
          className="relative bg-[#0B0C0E] flex-1"
        >
          {/* CLICK-ANYWHERE TOP TIMECODE RULER BAR (Instant Playhead Scroller) */}
          <div
            onMouseDown={(e) => {
              e.stopPropagation();
              setIsScrubbingRuler(true);
              seekFromClientX(e.clientX);
            }}
            onClick={(e) => {
              e.stopPropagation();
              seekFromClientX(e.clientX);
            }}
            onTouchStart={(e) => {
              e.stopPropagation();
              setIsScrubbingRuler(true);
              const touch = e.touches[0];
              if (touch) seekFromClientX(touch.clientX);
            }}
            onTouchMove={(e) => {
              const touch = e.touches[0];
              if (touch) seekFromClientX(touch.clientX);
            }}
            onTouchEnd={() => setIsScrubbingRuler(false)}
            title="Click or drag anywhere on this top ruler bar to move the playhead scroller"
            className="h-8 border-b border-slate-700/90 bg-[#101319] hover:bg-[#151922] relative cursor-ew-resize touch-none transition-colors"
          >
            {/* Subtle progress fill along the top ruler up to currentTime */}
            <div
              style={{ width: `${currentTime * pixelsPerSecond}px` }}
              className="absolute inset-y-0 left-0 bg-amber-500/10 pointer-events-none"
            />

            {secondsMarks.map((sec) => (
              <div
                key={sec}
                style={{ left: `${sec * pixelsPerSecond}px` }}
                className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
              >
                <span className="text-[10px] font-mono tabular-nums text-slate-400 pl-1 pt-0.5">
                  {sec}s
                </span>
                <div className="h-2.5 w-px bg-slate-600" />
              </div>
            ))}
          </div>

          {/* Track Lanes */}
          {project.tracks.map((track) => {
            const rowHeight = Math.round(track.heightPx * rowHeightMultiplier);
            const trackClips = project.clips.filter((c) => c.trackId === track.id);

            return (
              <div
                key={track.id}
                style={{ height: `${rowHeight}px` }}
                onClick={(e) => {
                  if (e.target === e.currentTarget) {
                    seekFromClientX(e.clientX);
                    onSelectClip(null);
                  }
                }}
                className={`relative border-b border-slate-800/60 ${
                  track.muted ? 'opacity-40' : ''
                } ${track.locked ? 'bg-slate-900/30' : 'bg-[#0B0C0E]'}`}
              >
                {secondsMarks.map((sec) => (
                  <div
                    key={sec}
                    style={{ left: `${sec * pixelsPerSecond}px` }}
                    className="absolute inset-y-0 w-px bg-slate-800/30 pointer-events-none"
                  />
                ))}

                {trackClips.map((clip) => {
                  const leftPx = clip.startTime * pixelsPerSecond;
                  const widthPx = Math.max(40, clip.duration * pixelsPerSecond);
                  const isSelected = clip.id === selectedClipId;

                  const clipTheme =
                    track.id === 'V1'
                      ? 'bg-amber-500/15 border-amber-500/60 text-amber-100'
                      : track.id === 'V2'
                      ? 'bg-cyan-500/15 border-cyan-500/60 text-cyan-100'
                      : track.id === 'FX1'
                      ? 'bg-purple-500/15 border-purple-500/60 text-purple-100'
                      : 'bg-emerald-500/15 border-emerald-500/60 text-emerald-100';

                  return (
                    <div
                      key={clip.id}
                      style={{
                        left: `${leftPx}px`,
                        width: `${widthPx}px`,
                      }}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        onSelectClip(clip.id);
                        if (!track.locked && rulerRef.current) {
                          const parentRect = rulerRef.current.getBoundingClientRect();
                          const clickSec = (e.clientX - parentRect.left) / pixelsPerSecond;
                          setDragOffsetSec(clickSec - clip.startTime);
                          setDraggingClipId(clip.id);
                        }
                      }}
                      onTouchStart={(e) => {
                        e.stopPropagation();
                        onSelectClip(clip.id);
                        const touch = e.touches[0];
                        if (touch && !track.locked && rulerRef.current) {
                          const parentRect = rulerRef.current.getBoundingClientRect();
                          const clickSec = (touch.clientX - parentRect.left) / pixelsPerSecond;
                          setDragOffsetSec(clickSec - clip.startTime);
                          setDraggingClipId(clip.id);
                        }
                      }}
                      className={`group absolute top-1 bottom-1 rounded-md border pl-3 pr-5 flex items-center justify-between overflow-hidden cursor-grab active:cursor-grabbing transition-shadow touch-none ${clipTheme} ${
                        isSelected ? 'ring-2 ring-amber-400 shadow-lg z-10' : 'hover:brightness-110'
                      }`}
                    >
                      {/* Left-Edge Trim / Expand Handle */}
                      <div
                        title="Drag left edge to trim or restore start of clip"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectClip(clip.id);
                          if (track.locked) return;
                          setResizingClip({
                            clipId: clip.id,
                            edge: 'left',
                            initialStartX: e.clientX,
                            initialStartTime: clip.startTime,
                            initialDuration: clip.duration,
                            initialMediaOffset: clip.mediaOffset || 0,
                          });
                        }}
                        onTouchStart={(e) => {
                          e.stopPropagation();
                          onSelectClip(clip.id);
                          const touch = e.touches[0];
                          if (!touch || track.locked) return;
                          setResizingClip({
                            clipId: clip.id,
                            edge: 'left',
                            initialStartX: touch.clientX,
                            initialStartTime: clip.startTime,
                            initialDuration: clip.duration,
                            initialMediaOffset: clip.mediaOffset || 0,
                          });
                        }}
                        className="absolute left-0 inset-y-0 w-2.5 bg-white/10 hover:bg-amber-400/80 active:bg-amber-400 cursor-ew-resize z-20 flex items-center justify-center"
                      >
                        <div className="w-0.5 h-3 bg-white/60 rounded-full" />
                      </div>

                      {clip.thumbnailUrl && track.id === 'V1' && (
                        <div className="absolute inset-0 opacity-30 flex pointer-events-none">
                          <img
                            src={clip.thumbnailUrl}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}

                      {track.kind === 'audio' && clip.waveformPeaks && (
                        <div className="absolute inset-x-3 bottom-1 top-3.5 flex items-end gap-0.5 opacity-45 pointer-events-none">
                          {clip.waveformPeaks.map((pk, idx) => (
                            <div
                              key={idx}
                              style={{ height: `${pk}%` }}
                              className="flex-1 bg-emerald-400 rounded-t-[1px]"
                            />
                          ))}
                        </div>
                      )}

                      <div className="relative z-10 flex items-center gap-1 min-w-0 pointer-events-none">
                        {clip.muted ? (
                          <VolumeX className="w-3 h-3 text-rose-400 shrink-0" />
                        ) : clip.videoUrl ? (
                          <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
                        ) : null}
                        <span className="text-[11px] font-medium truncate">{clip.title}</span>
                        {clip.motionSpeed && clip.motionSpeed !== 1 && (
                          <span className="font-mono text-[9px] px-1 py-0.2 rounded bg-cyan-500/30 text-cyan-200 shrink-0">
                            {clip.motionSpeed}x
                          </span>
                        )}
                        {clip.audioDetached && (
                          <span className="font-mono text-[9px] text-amber-300 opacity-85 shrink-0">
                            · DETACHED
                          </span>
                        )}
                        {clip.muted && !clip.audioDetached && (
                          <span className="font-mono text-[9px] text-rose-300 opacity-90 shrink-0">
                            · MUTED
                          </span>
                        )}
                      </div>

                      <span className="relative z-10 font-mono text-[10px] tabular-nums opacity-85 shrink-0 ml-1 pointer-events-none">
                        {clip.duration.toFixed(1)}s
                      </span>

                      {/* Prominent Right-Edge Grab Handle to Expand / Trim Video, Image, or Music Clip */}
                      <div
                        title="Grab and drag right edge to expand or trim clip duration"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectClip(clip.id);
                          if (track.locked) return;
                          setResizingClip({
                            clipId: clip.id,
                            edge: 'right',
                            initialStartX: e.clientX,
                            initialStartTime: clip.startTime,
                            initialDuration: clip.duration,
                            initialMediaOffset: clip.mediaOffset || 0,
                          });
                        }}
                        onTouchStart={(e) => {
                          e.stopPropagation();
                          onSelectClip(clip.id);
                          const touch = e.touches[0];
                          if (!touch || track.locked) return;
                          setResizingClip({
                            clipId: clip.id,
                            edge: 'right',
                            initialStartX: touch.clientX,
                            initialStartTime: clip.startTime,
                            initialDuration: clip.duration,
                            initialMediaOffset: clip.mediaOffset || 0,
                          });
                        }}
                        className="absolute right-0 inset-y-0 w-4 sm:w-3.5 bg-amber-400/25 hover:bg-amber-400/85 active:bg-amber-400 border-l border-amber-300/40 cursor-ew-resize z-20 flex items-center justify-center transition-colors"
                      >
                        <div className="flex gap-[1px]">
                          <div className="w-[1.5px] h-3.5 bg-amber-200 rounded-full" />
                          <div className="w-[1.5px] h-3.5 bg-amber-200 rounded-full" />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}

          {/* Interactive SMPTE Playhead Line & Draggable Top Scroller Handle */}
          <div
            style={{ left: `${currentTime * pixelsPerSecond}px` }}
            onMouseDown={(e) => {
              e.stopPropagation();
              setIsScrubbingRuler(true);
            }}
            onTouchStart={(e) => {
              e.stopPropagation();
              setIsScrubbingRuler(true);
            }}
            className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-30 cursor-ew-resize"
          >
            <div
              title="Drag playhead scroller"
              className="w-4 h-4 -ml-[7px] bg-amber-400 rotate-45 rounded-[3px] shadow-md border border-slate-950"
            />
          </div>
        </div>
      </div>
    </section>
  );
};
