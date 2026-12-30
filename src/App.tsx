import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  Film,
  FolderPlus,
  Layers,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Wand2,
} from 'lucide-react';
import {
  AudioTrackChannel,
  BatchRenderJob,
  CaptionSegment,
  ColorGradeSettings,
  ProjectTemplate,
  ProjectWorkspace,
  TimelineClip,
  TimelineTrack,
  UIWorkspaceConfig,
} from './types';
import {
  createCleanWorkspaceProject,
  LUT_PRESETS,
} from './data/presets';
import { ProgramMonitor } from './components/ProgramMonitor';
import { ColorAndAudioInspector } from './components/ColorAndAudioInspector';
import { MultiTrackTimeline } from './components/MultiTrackTimeline';
import {
  EnhancedShot,
  LeftDockSection,
  PromptAndSynthesisDock,
} from './components/PromptAndSynthesisDock';
import { ExportMasterModal } from './components/ExportMasterModal';
import {
  analyzeAudioUrl,
  extractAudioFromVideoUrl,
  inspectVideoUrl,
} from './utils/mediaUtils';

const STORAGE_KEY_UI = 'kinoforge_ui_config_v2';

export default function App() {
  const [projects, setProjects] = useState<ProjectWorkspace[]>(() => [
    createCleanWorkspaceProject('Sequence 01', '16:9', '1080p', 24),
  ]);
  const [activeProjectId, setActiveProjectId] = useState<string>(() => projects[0].id);
  const [batchQueue, setBatchQueue] = useState<BatchRenderJob[]>([]);

  // Desktop dock tabs
  const [leftDockTab, setLeftDockTab] = useState<LeftDockSection>('prompt');
  const [rightInspectorTab, setRightInspectorTab] = useState<'color' | 'audio' | 'clip'>('color');

  // Mobile (< lg) thumb-zone active view switcher
  const [mobileActiveView, setMobileActiveView] = useState<
    'studio' | 'prompt' | 'links' | 'inspector' | 'batch' | 'templates'
  >('studio');

  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);

  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isLooping, setIsLooping] = useState<boolean>(true);
  const [isMuted, setIsMuted] = useState<boolean>(false);

  const [isSynthesizingVideo, setIsSynthesizingVideo] = useState<boolean>(false);
  const [isRunningBatch, setIsRunningBatch] = useState<boolean>(false);
  const [synthesisStatusText, setSynthesisStatusText] = useState<string>('');
  const [statusBanner, setStatusBanner] = useState<{ type: 'info' | 'error'; message: string } | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false);

  const [uiConfig, setUiConfig] = useState<UIWorkspaceConfig>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_UI);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return {
      layoutPreset: 'standard-nle',
      showLeftDock: true,
      showRightInspector: true,
      showScopesOverlay: true,
      showSafeGuides: true,
      timelineDensity: 'standard',
      accentColor: 'amber',
      themeMode: 'dark',
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_UI, JSON.stringify(uiConfig));
    } catch {
      // ignore
    }
  }, [uiConfig]);

  // Real Audio Playback Elements for Track A1 and Track A2
  const activeA1AudioRef = useRef<{ clipId: string; el: HTMLAudioElement } | null>(null);
  const activeA2AudioRef = useRef<{ clipId: string; el: HTMLAudioElement } | null>(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  const selectedClip = useMemo(
    () => activeProject.clips.find((c) => c.id === selectedClipId),
    [activeProject.clips, selectedClipId]
  );

  // Playback Loop via requestAnimationFrame
  useEffect(() => {
    if (!isPlaying) return;
    let lastTimestamp = performance.now();
    let frameId: number;

    const tick = (now: number) => {
      const dt = (now - lastTimestamp) / 1000;
      lastTimestamp = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next >= activeProject.durationSeconds) {
          if (isLooping) {
            return 0;
          }
          setIsPlaying(false);
          return activeProject.durationSeconds;
        }
        return next;
      });
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isPlaying, isLooping, activeProject.durationSeconds]);

  // Synchronize real audio clips on Track A1 and Track A2 during timeline playback
  useEffect(() => {
    const syncAudioTrack = (
      trackId: 'A1' | 'A2',
      refObj: React.MutableRefObject<{ clipId: string; el: HTMLAudioElement } | null>
    ) => {
      const track = activeProject.tracks.find((t) => t.id === trackId);
      const ch = activeProject.audioChannels.find((c) => c.id === trackId);
      const masterCh = activeProject.audioChannels.find((c) => c.id === 'MASTER');

      const isTrackAudible =
        isPlaying && !isMuted && !track?.muted && !ch?.muted && !masterCh?.muted;

      if (!isTrackAudible) {
        if (refObj.current) {
          refObj.current.el.pause();
          refObj.current = null;
        }
        return;
      }

      const clip = activeProject.clips.find(
        (c) =>
          c.trackId === trackId &&
          !c.muted &&
          c.audioUrl &&
          currentTime >= c.startTime &&
          currentTime < c.startTime + c.duration
      );

      if (!clip || !clip.audioUrl) {
        if (refObj.current) {
          refObj.current.el.pause();
          refObj.current = null;
        }
        return;
      }

      const totalDb = (ch?.volumeDb ?? 0) + (masterCh?.volumeDb ?? 0);
      const volume = Math.min(1, Math.max(0.01, Math.pow(10, totalDb / 20)));
      const speed = Math.max(0.25, Math.min(4, clip.motionSpeed || 1));
      const baseOffset = clip.mediaOffset || 0;

      if (!refObj.current || refObj.current.clipId !== clip.id) {
        if (refObj.current) {
          refObj.current.el.pause();
        }
        const audio = new Audio(clip.audioUrl);
        audio.loop = true;
        audio.volume = volume;
        audio.playbackRate = speed;
        audio.currentTime = baseOffset + Math.max(0, currentTime - clip.startTime) * speed;
        audio.play().catch(() => {});
        refObj.current = { clipId: clip.id, el: audio };
      } else {
        refObj.current.el.volume = volume;
        if (refObj.current.el.playbackRate !== speed) {
          refObj.current.el.playbackRate = speed;
        }
        const maxAudDur = Math.max(
          0.5,
          refObj.current.el.duration || clip.sourceDuration || clip.duration || 5
        );
        const expectedTime =
          (baseOffset + Math.max(0, currentTime - clip.startTime) * speed) % maxAudDur;
        if (Math.abs(refObj.current.el.currentTime - expectedTime) > 0.45) {
          refObj.current.el.currentTime = expectedTime;
        }
        if (refObj.current.el.paused) {
          refObj.current.el.play().catch(() => {});
        }
      }
    };

    syncAudioTrack('A1', activeA1AudioRef);
    syncAudioTrack('A2', activeA2AudioRef);
  }, [
    currentTime,
    isPlaying,
    isMuted,
    activeProject.clips,
    activeProject.tracks,
    activeProject.audioChannels,
  ]);

  // Stop audio on unmount or pause
  useEffect(() => {
    if (!isPlaying) {
      if (activeA1AudioRef.current) {
        activeA1AudioRef.current.el.pause();
        activeA1AudioRef.current = null;
      }
      if (activeA2AudioRef.current) {
        activeA2AudioRef.current.el.pause();
        activeA2AudioRef.current = null;
      }
    }
  }, [isPlaying]);

  const updateActiveProject = (updates: Partial<ProjectWorkspace>) => {
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProject.id ? { ...p, ...updates } : p))
    );
  };

  const handleUpdateColorGrade = (updates: Partial<ColorGradeSettings>) => {
    updateActiveProject({
      colorGrade: { ...activeProject.colorGrade, ...updates },
    });
  };

  const handleResetColorGrade = () => {
    handleUpdateColorGrade({ ...LUT_PRESETS[0].settings });
  };

  const handleUpdateAudioChannel = (channelId: string, updates: Partial<AudioTrackChannel>) => {
    updateActiveProject({
      audioChannels: activeProject.audioChannels.map((ch) =>
        ch.id === channelId ? { ...ch, ...updates } : ch
      ),
    });
  };

  const handleUpdateTrack = (trackId: TimelineTrack['id'], updates: Partial<TimelineTrack>) => {
    updateActiveProject({
      tracks: activeProject.tracks.map((t) => (t.id === trackId ? { ...t, ...updates } : t)),
    });
  };

  const handleUpdateClip = (clipId: string, updates: Partial<TimelineClip>) => {
    const updatedClips = activeProject.clips.map((c) =>
      c.id === clipId ? { ...c, ...updates } : c
    );
    const maxEnd = updatedClips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
    updateActiveProject({
      clips: updatedClips,
      durationSeconds: Math.max(activeProject.durationSeconds, Math.ceil(maxEnd)),
    });
  };

  const handleChangeClipSpeed = (clipId: string, speed: number) => {
    const target = activeProject.clips.find((c) => c.id === clipId);
    if (!target) return;
    handleUpdateClip(clipId, { motionSpeed: speed });
    setStatusBanner({
      type: 'info',
      message: `Set playback speed of "${target.title}" to ${speed}x.`,
    });
  };

  const handleDeleteClip = (clipId: string) => {
    updateActiveProject({
      clips: activeProject.clips.filter((c) => c.id !== clipId),
    });
    if (selectedClipId === clipId) {
      setSelectedClipId(null);
    }
  };

  // Toggle Mute / Unmute on an individual Video or Audio Clip
  const handleToggleMuteClip = (clipId?: string) => {
    const targetId = clipId || selectedClipId;
    if (!targetId) return;
    const target = activeProject.clips.find((c) => c.id === targetId);
    if (!target) return;

    const currentlyMuted = Boolean(target.muted || target.audioDetached);
    const nextMuted = !currentlyMuted;

    updateActiveProject({
      clips: activeProject.clips.map((c) =>
        c.id === target.id
          ? {
              ...c,
              muted: nextMuted,
              // If user explicitly unmutes the video clip, allow its audio to play again
              audioDetached: nextMuted ? c.audioDetached : false,
            }
          : c
      ),
    });

    setStatusBanner({
      type: 'info',
      message: nextMuted
        ? `Muted audio on clip "${target.title}".`
        : `Unmuted audio on clip "${target.title}".`,
    });
  };

  // Detach Embedded Sound from an Uploaded / Linked Video Clip into a Standalone Audio Clip on Track A1 or A2
  const handleDetachAudioFromClip = async (
    clipId?: string,
    targetTrack: 'A1' | 'A2' = 'A1'
  ) => {
    const targetId = clipId || selectedClipId;
    const videoClip =
      (targetId ? activeProject.clips.find((c) => c.id === targetId) : undefined) ||
      activeProject.clips.find(
        (c) =>
          c.trackId === 'V1' &&
          c.videoUrl &&
          currentTime >= c.startTime &&
          currentTime < c.startTime + c.duration
      );

    if (!videoClip || !videoClip.videoUrl) {
      setStatusBanner({
        type: 'info',
        message: 'Select an uploaded or linked video clip on Track V1 to detach its audio.',
      });
      return;
    }

    setStatusBanner({
      type: 'info',
      message: `Detaching audio stream from "${videoClip.title}" to Track ${targetTrack}...`,
    });

    try {
      const extracted = await extractAudioFromVideoUrl(
        videoClip.videoUrl,
        videoClip.duration,
        24
      );

      const detachedAudioClip: TimelineClip = {
        id: `clip-detached-audio-${Date.now()}`,
        trackId: targetTrack,
        title: `Detached Audio · ${videoClip.title}`,
        type: targetTrack === 'A1' ? 'audio-vo' : 'audio-score',
        startTime: videoClip.startTime,
        duration: videoClip.duration || extracted.durationSeconds,
        audioUrl: extracted.wavBlobUrl,
        waveformPeaks: extracted.waveformPeaks,
        cameraMotion: 'static-lock',
        motionSpeed: 1.0,
        stylePreset: activeProject.selectedStyle,
      };

      const updatedClips = activeProject.clips
        .map((c) =>
          c.id === videoClip.id
            ? {
                ...c,
                muted: true,
                audioDetached: true,
              }
            : c
        )
        .concat(detachedAudioClip);

      updateActiveProject({
        clips: updatedClips,
      });

      setSelectedClipId(detachedAudioClip.id);
      setRightInspectorTab('clip');
      setStatusBanner({
        type: 'info',
        message: extracted.hasEmbeddedAudio
          ? `Detached audio from "${videoClip.title}" onto Track ${targetTrack} and muted the video clip.`
          : `Created detached silent audio stem for "${videoClip.title}" on Track ${targetTrack} (source video had no embedded audio stream) and muted the video clip.`,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to detach audio from this video clip.',
      });
    }
  };

  // Import Local Video, Image, or Audio File onto Timeline
  const handleImportMediaFile = async (file: File) => {
    setStatusBanner(null);
    try {
      if (file.type.startsWith('video/')) {
        const objectUrl = URL.createObjectURL(file);
        const { durationSeconds, thumbnailUrl } = await inspectVideoUrl(objectUrl);
        const v1Clips = activeProject.clips.filter((c) => c.trackId === 'V1');
        const endOfV1 = v1Clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);

        const newClip: TimelineClip = {
          id: `clip-vid-${Date.now()}`,
          trackId: 'V1',
          title: file.name.replace(/\.[^.]+$/, ''),
          type: 'video',
          startTime: endOfV1,
          duration: durationSeconds,
          videoUrl: objectUrl,
          thumbnailUrl,
          cameraMotion: 'static-lock',
          motionSpeed: 1.0,
          stylePreset: activeProject.selectedStyle,
        };

        updateActiveProject({
          clips: [...activeProject.clips, newClip],
          durationSeconds: Math.max(activeProject.durationSeconds, Math.ceil(endOfV1 + durationSeconds)),
        });
        setSelectedClipId(newClip.id);
        setCurrentTime(endOfV1);
        setMobileActiveView('studio');
        setStatusBanner({
          type: 'info',
          message: `Imported video "${file.name}" (${durationSeconds}s) onto Track V1.`,
        });
      } else if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            const v1Clips = activeProject.clips.filter((c) => c.trackId === 'V1');
            const endOfV1 = v1Clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
            const dur = parseInt(activeProject.targetClipDuration, 10) || 5;

            const newClip: TimelineClip = {
              id: `clip-img-${Date.now()}`,
              trackId: 'V1',
              title: file.name.replace(/\.[^.]+$/, ''),
              type: 'image-motion',
              startTime: endOfV1,
              duration: dur,
              thumbnailUrl: reader.result,
              cameraMotion: activeProject.selectedCameraMotion,
              motionSpeed: 1.0,
              stylePreset: activeProject.selectedStyle,
            };

            updateActiveProject({
              clips: [...activeProject.clips, newClip],
              keyframeImageUrl: reader.result,
              durationSeconds: Math.max(activeProject.durationSeconds, endOfV1 + dur),
            });
            setSelectedClipId(newClip.id);
            setCurrentTime(endOfV1);
            setMobileActiveView('studio');
            setStatusBanner({
              type: 'info',
              message: `Imported image "${file.name}" onto Track V1 with ${activeProject.selectedCameraMotion} motion.`,
            });
          }
        };
        reader.readAsDataURL(file);
      } else if (file.type.startsWith('audio/')) {
        const objectUrl = URL.createObjectURL(file);
        const { durationSeconds, waveformPeaks } = await analyzeAudioUrl(objectUrl, 24);
        const a2Clips = activeProject.clips.filter((c) => c.trackId === 'A2');
        const endOfA2 = a2Clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);

        const newClip: TimelineClip = {
          id: `clip-aud-${Date.now()}`,
          trackId: 'A2',
          title: file.name.replace(/\.[^.]+$/, ''),
          type: 'audio-score',
          startTime: endOfA2,
          duration: durationSeconds,
          audioUrl: objectUrl,
          waveformPeaks,
          cameraMotion: 'static-lock',
          motionSpeed: 1.0,
          stylePreset: activeProject.selectedStyle,
        };

        updateActiveProject({
          clips: [...activeProject.clips, newClip],
          durationSeconds: Math.max(activeProject.durationSeconds, Math.ceil(endOfA2 + durationSeconds)),
        });
        setSelectedClipId(newClip.id);
        setMobileActiveView('studio');
        setStatusBanner({
          type: 'info',
          message: `Imported audio "${file.name}" (${durationSeconds}s) onto Track A2.`,
        });
      }
    } catch (err: unknown) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to import media file.',
      });
    }
  };

  // Razor Split at Playhead
  const handleSplitAtPlayhead = () => {
    const targetClip =
      (selectedClip &&
      currentTime > selectedClip.startTime + 0.3 &&
      currentTime < selectedClip.startTime + selectedClip.duration - 0.3
        ? selectedClip
        : undefined) ||
      activeProject.clips.find(
        (c) =>
          c.trackId === 'V1' &&
          currentTime > c.startTime + 0.3 &&
          currentTime < c.startTime + c.duration - 0.3
      );

    if (!targetClip) {
      setStatusBanner({
        type: 'info',
        message: 'Position the playhead inside a clip (at least 0.3s from its edges) to razor-split it.',
      });
      return;
    }

    const firstHalfDuration = Number((currentTime - targetClip.startTime).toFixed(2));
    const secondHalfDuration = Number((targetClip.duration - firstHalfDuration).toFixed(2));
    const originalFullDuration = targetClip.sourceDuration || targetClip.duration;
    const baseOffset = targetClip.mediaOffset || 0;
    const secondPartOffset = Number(
      (baseOffset + firstHalfDuration * (targetClip.motionSpeed || 1)).toFixed(2)
    );

    const secondClip: TimelineClip = {
      ...targetClip,
      id: `clip-split-${Date.now()}`,
      title: `${targetClip.title} (Part B)`,
      startTime: Number(currentTime.toFixed(2)),
      duration: secondHalfDuration,
      mediaOffset: secondPartOffset,
      sourceDuration: originalFullDuration,
    };

    const updatedClips = activeProject.clips
      .map((c) =>
        c.id === targetClip.id
          ? {
              ...c,
              duration: firstHalfDuration,
              sourceDuration: originalFullDuration,
            }
          : c
      )
      .concat(secondClip);

    updateActiveProject({ clips: updatedClips });
    setSelectedClipId(secondClip.id);
    setStatusBanner({
      type: 'info',
      message: `Split "${targetClip.title}" at ${currentTime.toFixed(2)}s. Drag the right end of either clip to expand it back out.`,
    });
  };

  const handleDuplicateSelectedClip = () => {
    if (!selectedClip) return;
    const copyClip: TimelineClip = {
      ...selectedClip,
      id: `clip-dup-${Date.now()}`,
      title: `${selectedClip.title} Copy`,
      startTime: Number((selectedClip.startTime + selectedClip.duration).toFixed(2)),
    };
    const newTotalDuration = Math.max(
      activeProject.durationSeconds,
      Math.ceil(copyClip.startTime + copyClip.duration)
    );
    updateActiveProject({
      clips: [...activeProject.clips, copyClip],
      durationSeconds: newTotalDuration,
    });
    setSelectedClipId(copyClip.id);
  };

  const handleAddTitleClipAtPlayhead = () => {
    const newTitleClip: TimelineClip = {
      id: `clip-title-${Date.now()}`,
      trackId: 'V2',
      title: 'Title Overlay',
      type: 'title-overlay',
      startTime: Number(currentTime.toFixed(1)),
      duration: 4.0,
      overlayText: activeProject.name.toUpperCase(),
      overlaySubtext: `${activeProject.aspectRatio} · ${activeProject.resolution.toUpperCase()}`,
      cameraMotion: 'static-lock',
      motionSpeed: 1.0,
      stylePreset: activeProject.selectedStyle,
    };
    updateActiveProject({
      clips: [...activeProject.clips, newTitleClip],
    });
    setSelectedClipId(newTitleClip.id);
    setRightInspectorTab('clip');
  };

  const handleAddLutNodeAtPlayhead = () => {
    const newLutClip: TimelineClip = {
      id: `clip-lut-${Date.now()}`,
      trackId: 'FX1',
      title: `LUT · ${activeProject.colorGrade.lutPreset}`,
      type: 'color-lut',
      startTime: Number(currentTime.toFixed(1)),
      duration: Math.max(4, activeProject.durationSeconds - currentTime),
      cameraMotion: 'static-lock',
      motionSpeed: 1.0,
      stylePreset: activeProject.selectedStyle,
    };
    updateActiveProject({
      clips: [...activeProject.clips, newLutClip],
    });
    setSelectedClipId(newLutClip.id);
    setRightInspectorTab('color');
  };

  // Load a Full Video URL onto Track V1
  const handleLoadVideoLinkToTimeline = async (videoUrl: string, titleHint?: string) => {
    let durationSeconds = 15;
    let thumbnailUrl: string | undefined;

    try {
      const inspected = await inspectVideoUrl(videoUrl);
      durationSeconds = inspected.durationSeconds;
      thumbnailUrl = inspected.thumbnailUrl;
    } catch {
      // Cross-origin video or streaming page: still allow adding direct video URL clip
    }

    const v1Clips = activeProject.clips.filter((c) => c.trackId === 'V1');
    const endOfV1 = v1Clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
    const urlLabel =
      titleHint ||
      videoUrl
        .split('/')
        .pop()
        ?.split('?')[0]
        ?.slice(0, 28) ||
      'Linked Video';

    const newClip: TimelineClip = {
      id: `clip-link-${Date.now()}`,
      trackId: 'V1',
      title: urlLabel,
      type: 'video',
      startTime: endOfV1,
      duration: durationSeconds,
      videoUrl,
      thumbnailUrl,
      cameraMotion: 'static-lock',
      motionSpeed: 1.0,
      stylePreset: activeProject.selectedStyle,
    };

    updateActiveProject({
      sourceVideoUrl: videoUrl,
      clips: [...activeProject.clips, newClip],
      durationSeconds: Math.max(
        activeProject.durationSeconds,
        Math.ceil(endOfV1 + durationSeconds)
      ),
    });
    setSelectedClipId(newClip.id);
    setCurrentTime(endOfV1);
    setStatusBanner({
      type: 'info',
      message: `Loaded video link "${urlLabel}" onto Track V1.`,
    });
  };

  // Sync Extracted Timestamped Captions onto Track V2 (Titles & Subtitles)
  const handleSyncCaptionsToTimeline = (segments: CaptionSegment[]) => {
    if (!segments.length) return;

    const nonV2Clips = activeProject.clips.filter((c) => c.trackId !== 'V2');
    const captionClips: TimelineClip[] = segments.map((seg, idx) => {
      const start = Math.max(0, Number(seg.startTime.toFixed(2)));
      const dur = Math.max(0.8, Number((seg.endTime - seg.startTime).toFixed(2)));
      return {
        id: `clip-cc-${Date.now()}-${idx}`,
        trackId: 'V2',
        title: `CC #${idx + 1} · ${seg.text.slice(0, 18)}`,
        type: 'title-overlay',
        startTime: start,
        duration: dur,
        overlayText: seg.text,
        overlaySubtext: `CAPTION · ${start.toFixed(1)}s`,
        cameraMotion: 'static-lock',
        motionSpeed: 1.0,
        stylePreset: activeProject.selectedStyle,
      };
    });

    const maxCaptionEnd = captionClips.reduce(
      (max, c) => Math.max(max, c.startTime + c.duration),
      0
    );

    updateActiveProject({
      clips: [...nonV2Clips, ...captionClips],
      durationSeconds: Math.max(activeProject.durationSeconds, Math.ceil(maxCaptionEnd)),
    });
    setSelectedClipId(captionClips[0]?.id || null);
    setCurrentTime(captionClips[0]?.startTime || 0);
    setMobileActiveView('studio');
    setStatusBanner({
      type: 'info',
      message: `Synced ${captionClips.length} timed captions onto Track V2.`,
    });
  };

  // Real Server-Side AI Video Synthesis (gemini-omni-1.2-flash)
  const handleSynthesizeVideoOmni = async (customClipToExtend?: TimelineClip, promptOverride?: string) => {
    const promptToUse = promptOverride || customClipToExtend?.prompt || activeProject.promptDraft;
    if (!promptToUse.trim()) return;

    setIsSynthesizingVideo(true);
    setSynthesisStatusText('Synthesizing AI Video via Gemini Omni Flash...');
    setStatusBanner(null);

    try {
      const response = await fetch('/api/video/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptToUse,
          stylePreset: customClipToExtend?.stylePreset || activeProject.selectedStyle,
          cameraMotion: customClipToExtend?.cameraMotion || activeProject.selectedCameraMotion,
          aspectRatio: activeProject.aspectRatio,
          resolution: activeProject.resolution,
          duration: activeProject.targetClipDuration,
          keyframeBase64: activeProject.keyframeImageUrl,
          previousInteractionId: customClipToExtend?.interactionId,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Video synthesis request failed');
      }

      let realDuration = parseInt(activeProject.targetClipDuration, 10) || 5;
      let posterUrl = activeProject.keyframeImageUrl;

      try {
        const inspected = await inspectVideoUrl(data.videoUrl);
        realDuration = inspected.durationSeconds;
        posterUrl = inspected.thumbnailUrl;
      } catch {
        // Use targetClipDuration if metadata inspection is cross-origin restricted
      }

      const v1Clips = activeProject.clips.filter((c) => c.trackId === 'V1');
      const endOfV1 = v1Clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);

      const newClip: TimelineClip = {
        id: `clip-omni-${Date.now()}`,
        trackId: 'V1',
        title: `Omni Video · ${promptToUse.slice(0, 20)}`,
        type: 'video',
        startTime: endOfV1,
        duration: realDuration,
        prompt: promptToUse,
        videoUrl: data.videoUrl,
        thumbnailUrl: posterUrl,
        cameraMotion: activeProject.selectedCameraMotion,
        motionSpeed: 1.0,
        stylePreset: activeProject.selectedStyle,
        interactionId: data.interactionId,
      };

      const nextDuration = Math.max(activeProject.durationSeconds, Math.ceil(endOfV1 + realDuration));
      updateActiveProject({
        clips: [...activeProject.clips, newClip],
        durationSeconds: nextDuration,
      });
      setSelectedClipId(newClip.id);
      setCurrentTime(endOfV1);
      setMobileActiveView('studio');
      setStatusBanner({
        type: 'info',
        message: 'Synthesized MP4 video clip via Gemini Omni Flash and added to Track V1.',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Video synthesis encountered an error.';
      setStatusBanner({ type: 'error', message: msg });
    } finally {
      setIsSynthesizingVideo(false);
    }
  };

  // Real Server-Side AI Keyframe Synthesis (gemini-3.1-flash-lite-image)
  const handleSynthesizeKeyframeClip = async (promptOverride?: string) => {
    const promptToUse = promptOverride || activeProject.promptDraft;
    if (!promptToUse.trim()) return;

    setIsSynthesizingVideo(true);
    setSynthesisStatusText('Synthesizing Optical Keyframe via Gemini Flash Image...');
    setStatusBanner(null);

    try {
      const response = await fetch('/api/storyboard/frame', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptToUse,
          stylePreset: activeProject.selectedStyle,
          aspectRatio: activeProject.aspectRatio,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Keyframe synthesis failed');
      }

      const v1Clips = activeProject.clips.filter((c) => c.trackId === 'V1');
      const endOfV1 = v1Clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
      const clipDurationNum = parseInt(activeProject.targetClipDuration, 10) || 5;

      const newClip: TimelineClip = {
        id: `clip-kf-${Date.now()}`,
        trackId: 'V1',
        title: `AI Keyframe · ${promptToUse.slice(0, 20)}`,
        type: 'image-motion',
        startTime: endOfV1,
        duration: clipDurationNum,
        prompt: promptToUse,
        thumbnailUrl: data.imageUrl,
        cameraMotion: activeProject.selectedCameraMotion,
        motionSpeed: 1.0,
        stylePreset: activeProject.selectedStyle,
        interactionId: data.interactionId,
      };

      const nextDuration = Math.max(activeProject.durationSeconds, endOfV1 + clipDurationNum);
      updateActiveProject({
        clips: [...activeProject.clips, newClip],
        keyframeImageUrl: data.imageUrl,
        durationSeconds: nextDuration,
      });
      setSelectedClipId(newClip.id);
      setCurrentTime(endOfV1);
      setMobileActiveView('studio');
      setStatusBanner({
        type: 'info',
        message: 'Synthesized AI keyframe clip and placed it onto Track V1.',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Keyframe synthesis failed.';
      setStatusBanner({ type: 'error', message: msg });
    } finally {
      setIsSynthesizingVideo(false);
    }
  };

  // Real Multi-Shot Storyboard Sequence Synthesis
  const handleSynthesizeStoryboardSequence = async (shots: EnhancedShot[]) => {
    if (!shots.length) return;
    setIsSynthesizingVideo(true);
    setStatusBanner(null);

    try {
      const v1Clips = activeProject.clips.filter((c) => c.trackId === 'V1');
      let cursor = v1Clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
      const synthesizedClips: TimelineClip[] = [];

      for (let i = 0; i < shots.length; i++) {
        const shot = shots[i];
        setSynthesisStatusText(
          `Synthesizing Shot ${i + 1} of ${shots.length}: "${shot.title}"...`
        );
        const res = await fetch('/api/storyboard/frame', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: shot.visualPrompt,
            stylePreset: activeProject.selectedStyle,
            aspectRatio: activeProject.aspectRatio,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.imageUrl) {
          throw new Error(data.error || `Failed to synthesize shot ${i + 1}`);
        }

        const dur = Math.max(3, Math.min(12, shot.durationSec || 5));
        const clip: TimelineClip = {
          id: `clip-sb-${Date.now()}-${i}`,
          trackId: 'V1',
          title: `0${shot.shotNumber} · ${shot.title}`,
          type: 'image-motion',
          startTime: cursor,
          duration: dur,
          prompt: shot.visualPrompt,
          thumbnailUrl: data.imageUrl,
          cameraMotion: i % 2 === 0 ? 'dolly-in' : 'pan-right',
          motionSpeed: 1.0,
          stylePreset: activeProject.selectedStyle,
          interactionId: data.interactionId,
        };
        cursor += dur;
        synthesizedClips.push(clip);
      }

      updateActiveProject({
        clips: [...activeProject.clips, ...synthesizedClips],
        durationSeconds: Math.max(activeProject.durationSeconds, cursor),
      });
      setSelectedClipId(synthesizedClips[0]?.id || null);
      setCurrentTime(synthesizedClips[0]?.startTime || 0);
      setMobileActiveView('studio');
      setStatusBanner({
        type: 'info',
        message: `Synthesized ${synthesizedClips.length}-shot AI sequence onto Track V1.`,
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Storyboard sequence synthesis failed.',
      });
    } finally {
      setIsSynthesizingVideo(false);
    }
  };

  // Add Real Decoded Voiceover WAV clip to Track A1
  const handleAddVoiceoverClip = (
    audioUrl: string,
    scriptText: string,
    voiceName: string,
    durationSeconds: number,
    waveformPeaks: number[]
  ) => {
    const newVoClip: TimelineClip = {
      id: `clip-vo-${Date.now()}`,
      trackId: 'A1',
      title: `VO (${voiceName}) · ${scriptText.slice(0, 18)}`,
      type: 'audio-vo',
      startTime: Number(currentTime.toFixed(1)),
      duration: durationSeconds,
      audioUrl,
      overlayText: scriptText,
      cameraMotion: 'static-lock',
      motionSpeed: 1.0,
      stylePreset: activeProject.selectedStyle,
      waveformPeaks,
    };
    updateActiveProject({
      clips: [...activeProject.clips, newVoClip],
      durationSeconds: Math.max(
        activeProject.durationSeconds,
        Math.ceil(currentTime + durationSeconds)
      ),
    });
    setSelectedClipId(newVoClip.id);
    setStatusBanner({
      type: 'info',
      message: `Added ${durationSeconds}s WAV voiceover (${voiceName}) onto Track A1.`,
    });
  };

  // Add Real Decoded Music Score or Imported Audio Clip to Track A2
  const handleAddMusicClip = (
    audioUrl: string,
    title: string,
    durationSeconds: number,
    waveformPeaks: number[]
  ) => {
    const a2Clips = activeProject.clips.filter((c) => c.trackId === 'A2');
    const endOfA2 = a2Clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);

    const newMusicClip: TimelineClip = {
      id: `clip-score-${Date.now()}`,
      trackId: 'A2',
      title,
      type: 'audio-score',
      startTime: endOfA2,
      duration: durationSeconds,
      audioUrl,
      cameraMotion: 'static-lock',
      motionSpeed: 1.0,
      stylePreset: activeProject.selectedStyle,
      waveformPeaks,
    };
    updateActiveProject({
      clips: [...activeProject.clips, newMusicClip],
      durationSeconds: Math.max(
        activeProject.durationSeconds,
        Math.ceil(endOfA2 + durationSeconds)
      ),
    });
    setSelectedClipId(newMusicClip.id);
    setStatusBanner({
      type: 'info',
      message: `Added "${title}" (${durationSeconds}s) onto Track A2.`,
    });
  };

  // Real Batch Queue Management
  const handleQueueBatchJob = (
    mode: 'video-omni' | 'keyframe-image',
    multiAspectPack = false
  ) => {
    if (!activeProject.promptDraft.trim()) return;

    if (multiAspectPack) {
      const ratios: ('16:9' | '9:16' | '1:1')[] = ['16:9', '9:16', '1:1'];
      const packJobs: BatchRenderJob[] = ratios.map((ar, idx) => ({
        id: `batch-${Date.now()}-${idx}`,
        projectId: activeProject.id,
        projectName: `${activeProject.name} (${ar})`,
        prompt: activeProject.promptDraft,
        stylePreset: activeProject.selectedStyle,
        cameraMotion: activeProject.selectedCameraMotion,
        aspectRatio: ar,
        resolution: activeProject.resolution,
        duration: activeProject.targetClipDuration,
        mode,
        status: 'queued',
        progress: 0,
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      }));
      setBatchQueue((prev) => [...packJobs, ...prev]);
      setLeftDockTab('batch');
      setMobileActiveView('batch');
      setStatusBanner({
        type: 'info',
        message: 'Queued 3 multi-aspect social media variants (16:9, 9:16, 1:1) to Batch Queue.',
      });
      return;
    }

    const newJob: BatchRenderJob = {
      id: `batch-${Date.now()}`,
      projectId: activeProject.id,
      projectName: activeProject.name,
      prompt: activeProject.promptDraft,
      stylePreset: activeProject.selectedStyle,
      cameraMotion: activeProject.selectedCameraMotion,
      aspectRatio: activeProject.aspectRatio,
      resolution: activeProject.resolution,
      duration: activeProject.targetClipDuration,
      mode,
      status: 'queued',
      progress: 0,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setBatchQueue((prev) => [newJob, ...prev]);
    setLeftDockTab('batch');
    setMobileActiveView('batch');
  };

  const executeSingleBatchJob = async (job: BatchRenderJob) => {
    setBatchQueue((prev) =>
      prev.map((j) =>
        j.id === job.id
          ? { ...j, status: 'synthesizing', progress: 25, errorMessage: undefined }
          : j
      )
    );

    try {
      if (job.mode === 'video-omni') {
        const res = await fetch('/api/video/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: job.prompt,
            stylePreset: job.stylePreset,
            cameraMotion: job.cameraMotion,
            aspectRatio: job.aspectRatio,
            resolution: job.resolution,
            duration: job.duration,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.videoUrl) {
          throw new Error(data.error || 'Video batch synthesis failed');
        }
        let thumbUrl: string | undefined;
        try {
          const inspected = await inspectVideoUrl(data.videoUrl);
          thumbUrl = inspected.thumbnailUrl;
        } catch {
          // optional thumbnail
        }
        setBatchQueue((prev) =>
          prev.map((j) =>
            j.id === job.id
              ? {
                  ...j,
                  status: 'completed',
                  progress: 100,
                  resultVideoUrl: data.videoUrl,
                  resultThumbnailUrl: thumbUrl,
                  interactionId: data.interactionId,
                }
              : j
          )
        );
      } else {
        const res = await fetch('/api/storyboard/frame', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: job.prompt,
            stylePreset: job.stylePreset,
            aspectRatio: job.aspectRatio,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.imageUrl) {
          throw new Error(data.error || 'Keyframe batch synthesis failed');
        }
        setBatchQueue((prev) =>
          prev.map((j) =>
            j.id === job.id
              ? {
                  ...j,
                  status: 'completed',
                  progress: 100,
                  resultThumbnailUrl: data.imageUrl,
                  interactionId: data.interactionId,
                }
              : j
          )
        );
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : 'Synthesis failed';
      setBatchQueue((prev) =>
        prev.map((j) =>
          j.id === job.id
            ? {
                ...j,
                status: 'failed',
                progress: 0,
                errorMessage: errorMsg,
              }
            : j
        )
      );
    }
  };

  const handleRunBatchQueue = async () => {
    const queuedJobs = batchQueue.filter((j) => j.status === 'queued');
    if (queuedJobs.length === 0) return;

    setIsRunningBatch(true);
    for (const job of queuedJobs) {
      await executeSingleBatchJob(job);
    }
    setIsRunningBatch(false);
  };

  const handleRetryBatchJob = async (jobId: string) => {
    const target = batchQueue.find((j) => j.id === jobId);
    if (!target) return;
    setIsRunningBatch(true);
    await executeSingleBatchJob(target);
    setIsRunningBatch(false);
  };

  const handleRemoveBatchJob = (jobId: string) => {
    setBatchQueue((prev) => prev.filter((j) => j.id !== jobId));
  };

  const handleInsertBatchJobToTimeline = (job: BatchRenderJob) => {
    const v1Clips = activeProject.clips.filter((c) => c.trackId === 'V1');
    const endOfV1 = v1Clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
    const dur = parseInt(job.duration, 10) || 5;

    const newClip: TimelineClip = {
      id: `clip-batch-${Date.now()}`,
      trackId: 'V1',
      title: `Batch · ${job.projectName}`,
      type: job.resultVideoUrl ? 'video' : 'image-motion',
      startTime: endOfV1,
      duration: dur,
      prompt: job.prompt,
      videoUrl: job.resultVideoUrl,
      thumbnailUrl: job.resultThumbnailUrl,
      cameraMotion: job.cameraMotion,
      motionSpeed: 1.0,
      stylePreset: job.stylePreset,
      interactionId: job.interactionId,
    };

    updateActiveProject({
      clips: [...activeProject.clips, newClip],
      durationSeconds: Math.max(activeProject.durationSeconds, endOfV1 + dur),
    });
    setSelectedClipId(newClip.id);
    setCurrentTime(endOfV1);
    setMobileActiveView('studio');
  };

  // Apply Studio Blueprint Template
  const handleApplyTemplate = (tpl: ProjectTemplate, synthesizeImmediately: boolean) => {
    updateActiveProject({
      aspectRatio: tpl.aspectRatio,
      resolution: tpl.resolution,
      fps: tpl.fps,
      promptDraft: tpl.defaultPrompt,
      selectedStyle: tpl.stylePreset,
      selectedCameraMotion: tpl.cameraMotion,
      colorGrade: { ...tpl.colorGrade },
    });
    setLeftDockTab('prompt');

    if (synthesizeImmediately) {
      handleSynthesizeKeyframeClip(tpl.defaultPrompt);
    } else {
      setMobileActiveView('prompt');
      setStatusBanner({
        type: 'info',
        message: `Loaded "${tpl.title}" optical blueprint (${tpl.aspectRatio} · ${tpl.colorGrade.lutPreset}).`,
      });
    }
  };

  const handleCreateNewProject = () => {
    const newProj = createCleanWorkspaceProject(
      `Sequence 0${projects.length + 1}`,
      '16:9',
      '1080p',
      24
    );
    setProjects((prev) => [...prev, newProj]);
    setActiveProjectId(newProj.id);
    setCurrentTime(0);
    setSelectedClipId(null);
  };

  const handleDeleteProject = (projId: string) => {
    if (projects.length <= 1) return;
    const remaining = projects.filter((p) => p.id !== projId);
    setProjects(remaining);
    if (activeProjectId === projId) {
      setActiveProjectId(remaining[0].id);
      setCurrentTime(0);
      setSelectedClipId(null);
    }
  };

  const handleUpdateUiConfig = (updates: Partial<UIWorkspaceConfig>) => {
    setUiConfig((prev) => {
      const next = { ...prev, ...updates };
      if (updates.layoutPreset === 'synthesis-focus') {
        next.showLeftDock = true;
        next.showRightInspector = false;
        next.timelineDensity = 'compact';
        setLeftDockTab('prompt');
      } else if (updates.layoutPreset === 'colorist-suite') {
        next.showLeftDock = false;
        next.showRightInspector = true;
        next.showScopesOverlay = true;
        setRightInspectorTab('color');
      } else if (updates.layoutPreset === 'audio-mastering') {
        next.showLeftDock = true;
        next.showRightInspector = true;
        next.timelineDensity = 'expanded';
        setRightInspectorTab('audio');
      } else if (updates.layoutPreset === 'standard-nle') {
        next.showLeftDock = true;
        next.showRightInspector = true;
        next.timelineDensity = 'standard';
      }
      return next;
    });
  };

  return (
    <div className="min-h-screen h-dvh flex flex-col bg-[#0B0C0E] text-[#F3F4F6] overflow-hidden">
      {/* STRICT 3-ZONE TOP BAR CONTRACT */}
      <header className="flex items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6 py-2.5 bg-[#0E1014] border-b border-slate-800/90 shrink-0">
        {/* Zone 1: Brand Title (Single text element wordmark) */}
        <a
          href="#studio"
          onClick={(e) => {
            e.preventDefault();
            setLeftDockTab('prompt');
            setMobileActiveView('studio');
          }}
          className="font-display text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          KinoForge Studio
        </a>

        {/* Zone 2: 4 Concise Single-Line Navigation Links */}
        <nav className="hidden lg:flex items-center gap-6 text-xs font-medium text-slate-400">
          <button
            type="button"
            onClick={() => {
              setUiConfig((c) => ({ ...c, showLeftDock: true }));
              setLeftDockTab('prompt');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
              leftDockTab === 'prompt'
                ? 'text-white underline decoration-amber-400 decoration-2 underline-offset-8'
                : 'hover:text-slate-200'
            }`}
          >
            Prompt Synthesis
          </button>

          <button
            type="button"
            onClick={() => {
              setUiConfig((c) => ({ ...c, showLeftDock: true }));
              setLeftDockTab('links');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
              leftDockTab === 'links'
                ? 'text-white underline decoration-amber-400 decoration-2 underline-offset-8'
                : 'hover:text-slate-200'
            }`}
          >
            Video Link & Captions
          </button>

          <button
            type="button"
            onClick={() => {
              setUiConfig((c) => ({ ...c, showLeftDock: true }));
              setLeftDockTab('batch');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
              leftDockTab === 'batch'
                ? 'text-white underline decoration-amber-400 decoration-2 underline-offset-8'
                : 'hover:text-slate-200'
            }`}
          >
            Batch Queue
          </button>

          <button
            type="button"
            onClick={() => {
              setUiConfig((c) => ({ ...c, showLeftDock: true }));
              setLeftDockTab('templates');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
              leftDockTab === 'templates'
                ? 'text-white underline decoration-amber-400 decoration-2 underline-offset-8'
                : 'hover:text-slate-200'
            }`}
          >
            Studio Presets
          </button>
        </nav>

        {/* Zone 3: 1 Primary Action Button */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => setIsExportModalOpen(true)}
            className="min-h-[38px] px-3.5 sm:px-4 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-500 hover:bg-emerald-400 rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            Publish & Export
          </button>
        </div>
      </header>

      {/* WORKSPACE UTILITY SUB-BAR: Simultaneous Multi-Project Tabs & Dock Toggles */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-1.5 bg-[#121418] border-b border-slate-800/80 text-xs shrink-0">
        {/* Left: Dock Toggle (Desktop) + Simultaneous Multi-Project Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setUiConfig((c) => ({ ...c, showLeftDock: !c.showLeftDock }))}
            title="Toggle Left Synthesis Dock"
            className="hidden lg:flex p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
          >
            {uiConfig.showLeftDock ? (
              <PanelLeftClose className="w-4 h-4" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" />
            )}
          </button>

          <div className="hidden lg:block h-4 w-px bg-slate-800 shrink-0" />

          <div className="flex items-center gap-1">
            {projects.map((proj) => {
              const isActive = proj.id === activeProject.id;
              return (
                <div
                  key={proj.id}
                  className={`flex items-center rounded-md border transition-colors shrink-0 ${
                    isActive
                      ? 'bg-slate-800 text-amber-300 border-slate-700'
                      : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setIsPlaying(false);
                      setActiveProjectId(proj.id);
                      setCurrentTime(0);
                      setSelectedClipId(proj.clips[0]?.id || null);
                    }}
                    className="px-2.5 py-1 text-xs font-medium whitespace-nowrap"
                  >
                    <span>{proj.name}</span>
                    <span className="ml-1.5 font-mono text-[10px] opacity-70">
                      {proj.aspectRatio}
                    </span>
                  </button>
                  {projects.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteProject(proj.id)}
                      title="Close Project Tab"
                      className="pr-2 text-slate-500 hover:text-rose-400"
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={handleCreateNewProject}
              title="Create Simultaneous Project Workspace"
              className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-slate-400 hover:text-amber-300 hover:bg-slate-800/60 transition-colors whitespace-nowrap shrink-0"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>+ New</span>
            </button>
          </div>
        </div>

        {/* Right: Status Banner & Desktop Layout Presets */}
        <div className="flex items-center gap-2 shrink-0">
          {statusBanner && (
            <div
              className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[11px] max-w-[220px] sm:max-w-md ${
                statusBanner.type === 'error'
                  ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                  : 'bg-amber-500/15 text-amber-200 border border-amber-500/30'
              }`}
            >
              <span className="truncate">{statusBanner.message}</span>
              <button
                type="button"
                onClick={() => setStatusBanner(null)}
                className="text-xs opacity-70 hover:opacity-100 ml-1"
              >
                ×
              </button>
            </div>
          )}

          <div className="hidden xl:flex items-center gap-1 bg-[#090A0D] p-0.5 rounded-lg border border-slate-800">
            {(
              [
                { id: 'standard-nle', label: 'Standard NLE' },
                { id: 'synthesis-focus', label: 'Prompt Focus' },
                { id: 'colorist-suite', label: 'Colorist' },
                { id: 'audio-mastering', label: 'Audio Mix' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleUpdateUiConfig({ layoutPreset: preset.id })}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  uiConfig.layoutPreset === preset.id
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              setUiConfig((c) => ({ ...c, showRightInspector: !c.showRightInspector }))
            }
            title="Toggle Right Inspector Panel"
            className="hidden lg:flex p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            {uiConfig.showRightInspector ? (
              <PanelRightClose className="w-4 h-4" />
            ) : (
              <PanelRightOpen className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* DESKTOP (lg:) WORKSPACE: 3-Column Upper Deck + Full-Width Multi-Track Timeline */}
      <div className="hidden lg:flex flex-1 flex-col min-h-0 overflow-hidden">
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {uiConfig.showLeftDock && (
            <PromptAndSynthesisDock
              activeSection={leftDockTab}
              project={activeProject}
              batchQueue={batchQueue}
              uiConfig={uiConfig}
              isSynthesizingVideo={isSynthesizingVideo}
              isRunningBatch={isRunningBatch}
              onSelectSection={setLeftDockTab}
              onUpdateProject={updateActiveProject}
              onSynthesizeVideoOmni={() => handleSynthesizeVideoOmni()}
              onSynthesizeKeyframeClip={() => handleSynthesizeKeyframeClip()}
              onSynthesizeStoryboardSequence={handleSynthesizeStoryboardSequence}
              onLoadVideoLinkToTimeline={handleLoadVideoLinkToTimeline}
              onSyncCaptionsToTimeline={handleSyncCaptionsToTimeline}
              onImportMediaFile={handleImportMediaFile}
              onQueueBatchJob={handleQueueBatchJob}
              onRunBatchQueue={handleRunBatchQueue}
              onRetryBatchJob={handleRetryBatchJob}
              onRemoveBatchJob={handleRemoveBatchJob}
              onInsertBatchJobToTimeline={handleInsertBatchJobToTimeline}
              onApplyTemplate={handleApplyTemplate}
              onUpdateUiConfig={handleUpdateUiConfig}
            />
          )}

          <main className="flex-1 min-w-0 h-full overflow-hidden">
            <ProgramMonitor
              project={activeProject}
              currentTime={currentTime}
              isPlaying={isPlaying}
              isLooping={isLooping}
              isMuted={isMuted}
              uiConfig={uiConfig}
              isSynthesizingVideo={isSynthesizingVideo}
              synthesisStatusText={synthesisStatusText}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onSeek={(t) => setCurrentTime(t)}
              onStepFrame={(dir) => {
                setIsPlaying(false);
                setCurrentTime((prev) =>
                  Math.max(
                    0,
                    Math.min(activeProject.durationSeconds, prev + dir * (1 / activeProject.fps))
                  )
                );
              }}
              onToggleLoop={() => setIsLooping((l) => !l)}
              onToggleMute={() => setIsMuted((m) => !m)}
              onSplitAtPlayhead={handleSplitAtPlayhead}
              onToggleSafeGuides={() =>
                setUiConfig((c) => ({ ...c, showSafeGuides: !c.showSafeGuides }))
              }
              onToggleScopes={() =>
                setUiConfig((c) => ({ ...c, showScopesOverlay: !c.showScopesOverlay }))
              }
              onOpenPromptStudio={() => {
                setUiConfig((c) => ({ ...c, showLeftDock: true }));
                setLeftDockTab('prompt');
              }}
              onOpenLinkExtractor={() => {
                setUiConfig((c) => ({ ...c, showLeftDock: true }));
                setLeftDockTab('links');
              }}
              onImportMediaFile={handleImportMediaFile}
              onToggleMuteClip={(id) => handleToggleMuteClip(id)}
              onDetachAudioFromClip={(id) => handleDetachAudioFromClip(id, 'A1')}
              onChangeClipSpeed={handleChangeClipSpeed}
              onPublishVideo={() => setIsExportModalOpen(true)}
            />
          </main>

          {uiConfig.showRightInspector && (
            <ColorAndAudioInspector
              project={activeProject}
              selectedClip={selectedClip}
              activeTab={rightInspectorTab}
              isPlaying={isPlaying}
              currentTime={currentTime}
              onSelectTab={setRightInspectorTab}
              onUpdateColorGrade={handleUpdateColorGrade}
              onResetColorGrade={handleResetColorGrade}
              onUpdateAudioChannel={handleUpdateAudioChannel}
              onUpdateClip={handleUpdateClip}
              onDeleteClip={handleDeleteClip}
              onToggleMuteClip={(id) => handleToggleMuteClip(id)}
              onDetachAudioFromClip={(id, track) => handleDetachAudioFromClip(id, track)}
              onExtendClipWithAI={(clip) => handleSynthesizeVideoOmni(clip)}
              onAddVoiceoverClip={handleAddVoiceoverClip}
              onAddMusicClip={handleAddMusicClip}
            />
          )}
        </div>

        <MultiTrackTimeline
          project={activeProject}
          currentTime={currentTime}
          selectedClipId={selectedClipId}
          uiConfig={uiConfig}
          onSeek={(t) => setCurrentTime(t)}
          onSelectClip={(id) => {
            setSelectedClipId(id);
            if (id) {
              const clicked = activeProject.clips.find((c) => c.id === id);
              if (clicked?.trackId === 'FX1') {
                setRightInspectorTab('color');
              } else if (clicked?.trackId === 'A1' || clicked?.trackId === 'A2') {
                setRightInspectorTab('audio');
              } else {
                setRightInspectorTab('clip');
              }
            }
          }}
          onUpdateTrack={handleUpdateTrack}
          onUpdateClip={handleUpdateClip}
          onChangeClipSpeed={handleChangeClipSpeed}
          onSplitAtPlayhead={handleSplitAtPlayhead}
          onDuplicateSelectedClip={handleDuplicateSelectedClip}
          onDeleteSelectedClip={() => {
            if (selectedClipId) handleDeleteClip(selectedClipId);
          }}
          onToggleMuteSelectedClip={() => handleToggleMuteClip()}
          onDetachAudioFromSelectedClip={() => handleDetachAudioFromClip( undefined, 'A1')}
          onAddTitleClipAtPlayhead={handleAddTitleClipAtPlayhead}
          onAddLutNodeAtPlayhead={handleAddLutNodeAtPlayhead}
          onChangeTimelineDensity={(density) => handleUpdateUiConfig({ timelineDensity: density })}
          onPublishVideo={() => setIsExportModalOpen(true)}
        />
      </div>

      {/* MOBILE & TABLET (< lg) TOUCH-OPTIMIZED WORKSPACE */}
      <div className="flex lg:hidden flex-1 flex-col min-h-0 overflow-hidden">
        {mobileActiveView === 'studio' && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            <div className="flex-1 min-h-0 overflow-hidden">
              <ProgramMonitor
                project={activeProject}
                currentTime={currentTime}
                isPlaying={isPlaying}
                isLooping={isLooping}
                isMuted={isMuted}
                uiConfig={uiConfig}
                isSynthesizingVideo={isSynthesizingVideo}
                synthesisStatusText={synthesisStatusText}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onSeek={(t) => setCurrentTime(t)}
                onStepFrame={(dir) => {
                  setIsPlaying(false);
                  setCurrentTime((prev) =>
                    Math.max(
                      0,
                      Math.min(activeProject.durationSeconds, prev + dir * (1 / activeProject.fps))
                    )
                  );
                }}
                onToggleLoop={() => setIsLooping((l) => !l)}
                onToggleMute={() => setIsMuted((m) => !m)}
                onSplitAtPlayhead={handleSplitAtPlayhead}
                onToggleSafeGuides={() =>
                  setUiConfig((c) => ({ ...c, showSafeGuides: !c.showSafeGuides }))
                }
                onToggleScopes={() =>
                  setUiConfig((c) => ({ ...c, showScopesOverlay: !c.showScopesOverlay }))
                }
                onOpenPromptStudio={() => {
                  setLeftDockTab('prompt');
                  setMobileActiveView('prompt');
                }}
                onOpenLinkExtractor={() => {
                  setLeftDockTab('links');
                  setMobileActiveView('links');
                }}
                onImportMediaFile={handleImportMediaFile}
                onToggleMuteClip={(id) => handleToggleMuteClip(id)}
                onDetachAudioFromClip={(id) => handleDetachAudioFromClip(id, 'A1')}
                onChangeClipSpeed={handleChangeClipSpeed}
                onPublishVideo={() => setIsExportModalOpen(true)}
              />
            </div>

            <MultiTrackTimeline
              project={activeProject}
              currentTime={currentTime}
              selectedClipId={selectedClipId}
              uiConfig={{ ...uiConfig, timelineDensity: 'compact' }}
              onSeek={(t) => setCurrentTime(t)}
              onSelectClip={(id) => {
                setSelectedClipId(id);
              }}
              onUpdateTrack={handleUpdateTrack}
              onUpdateClip={handleUpdateClip}
              onChangeClipSpeed={handleChangeClipSpeed}
              onSplitAtPlayhead={handleSplitAtPlayhead}
              onDuplicateSelectedClip={handleDuplicateSelectedClip}
              onDeleteSelectedClip={() => {
                if (selectedClipId) handleDeleteClip(selectedClipId);
              }}
              onToggleMuteSelectedClip={() => handleToggleMuteClip()}
              onDetachAudioFromSelectedClip={() => handleDetachAudioFromClip(undefined, 'A1')}
              onAddTitleClipAtPlayhead={handleAddTitleClipAtPlayhead}
              onAddLutNodeAtPlayhead={handleAddLutNodeAtPlayhead}
              onChangeTimelineDensity={(density) =>
                handleUpdateUiConfig({ timelineDensity: density })
              }
              onPublishVideo={() => setIsExportModalOpen(true)}
            />
          </div>
        )}

        {(mobileActiveView === 'prompt' ||
          mobileActiveView === 'links' ||
          mobileActiveView === 'batch' ||
          mobileActiveView === 'templates') && (
          <div className="flex-1 min-h-0 overflow-hidden">
            <PromptAndSynthesisDock
              activeSection={leftDockTab}
              project={activeProject}
              batchQueue={batchQueue}
              uiConfig={uiConfig}
              isSynthesizingVideo={isSynthesizingVideo}
              isRunningBatch={isRunningBatch}
              onSelectSection={(sec) => {
                setLeftDockTab(sec);
                if (sec === 'prompt') setMobileActiveView('prompt');
                else if (sec === 'links') setMobileActiveView('links');
                else if (sec === 'batch') setMobileActiveView('batch');
                else if (sec === 'templates') setMobileActiveView('templates');
              }}
              onUpdateProject={updateActiveProject}
              onSynthesizeVideoOmni={() => handleSynthesizeVideoOmni()}
              onSynthesizeKeyframeClip={() => handleSynthesizeKeyframeClip()}
              onSynthesizeStoryboardSequence={handleSynthesizeStoryboardSequence}
              onLoadVideoLinkToTimeline={handleLoadVideoLinkToTimeline}
              onSyncCaptionsToTimeline={handleSyncCaptionsToTimeline}
              onImportMediaFile={handleImportMediaFile}
              onQueueBatchJob={handleQueueBatchJob}
              onRunBatchQueue={handleRunBatchQueue}
              onRetryBatchJob={handleRetryBatchJob}
              onRemoveBatchJob={handleRemoveBatchJob}
              onInsertBatchJobToTimeline={handleInsertBatchJobToTimeline}
              onApplyTemplate={handleApplyTemplate}
              onUpdateUiConfig={handleUpdateUiConfig}
            />
          </div>
        )}

        {mobileActiveView === 'inspector' && (
          <div className="flex-1 min-h-0 overflow-hidden">
            <ColorAndAudioInspector
              project={activeProject}
              selectedClip={selectedClip}
              activeTab={rightInspectorTab}
              isPlaying={isPlaying}
              currentTime={currentTime}
              onSelectTab={setRightInspectorTab}
              onUpdateColorGrade={handleUpdateColorGrade}
              onResetColorGrade={handleResetColorGrade}
              onUpdateAudioChannel={handleUpdateAudioChannel}
              onUpdateClip={handleUpdateClip}
              onDeleteClip={handleDeleteClip}
              onToggleMuteClip={(id) => handleToggleMuteClip(id)}
              onDetachAudioFromClip={(id, track) => handleDetachAudioFromClip(id, track)}
              onExtendClipWithAI={(clip) => handleSynthesizeVideoOmni(clip)}
              onAddVoiceoverClip={handleAddVoiceoverClip}
              onAddMusicClip={handleAddMusicClip}
            />
          </div>
        )}

        {/* MOBILE FIXED BOTTOM THUMB-ZONE NAVIGATION BAR */}
        <nav className="grid grid-cols-5 items-center h-14 bg-[#0E1014]/95 backdrop-blur-md border-t border-slate-800/90 shrink-0 z-30">
          <button
            type="button"
            onClick={() => setMobileActiveView('studio')}
            className={`min-h-[44px] flex flex-col items-center justify-center transition-colors ${
              mobileActiveView === 'studio' ? 'text-amber-400' : 'text-slate-400'
            }`}
          >
            <Film className="w-4 h-4" />
            <span className="text-[10px] font-medium mt-0.5">Monitor</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLeftDockTab('links');
              setMobileActiveView('links');
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center transition-colors ${
              mobileActiveView === 'links' ? 'text-amber-400' : 'text-slate-400'
            }`}
          >
            <Captions className="w-4 h-4" />
            <span className="text-[10px] font-medium mt-0.5">Link & CC</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLeftDockTab('prompt');
              setMobileActiveView('prompt');
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center transition-colors ${
              mobileActiveView === 'prompt' || mobileActiveView === 'templates'
                ? 'text-amber-400'
                : 'text-slate-400'
            }`}
          >
            <Wand2 className="w-4 h-4" />
            <span className="text-[10px] font-medium mt-0.5">AI Create</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileActiveView('inspector')}
            className={`min-h-[44px] flex flex-col items-center justify-center transition-colors ${
              mobileActiveView === 'inspector' ? 'text-amber-400' : 'text-slate-400'
            }`}
          >
            <Palette className="w-4 h-4" />
            <span className="text-[10px] font-medium mt-0.5">Grade & Mix</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLeftDockTab('batch');
              setMobileActiveView('batch');
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center transition-colors ${
              mobileActiveView === 'batch' ? 'text-amber-400' : 'text-slate-400'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span className="text-[10px] font-medium mt-0.5">
              Batch ({batchQueue.length})
            </span>
          </button>
        </nav>
      </div>

      {/* Social Media & High-Resolution Master Export Modal */}
      <ExportMasterModal
        isOpen={isExportModalOpen}
        project={activeProject}
        onClose={() => setIsExportModalOpen(false)}
      />
    </div>
  );
}
