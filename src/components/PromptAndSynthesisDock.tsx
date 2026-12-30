import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Captions,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Link2,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  AspectRatioOption,
  BatchRenderJob,
  CameraMotionType,
  CaptionSegment,
  ExtractedVideoScript,
  ProjectTemplate,
  ProjectWorkspace,
  ResolutionOption,
  UIWorkspaceConfig,
} from '../types';
import {
  CAMERA_MOTION_OPTIONS,
  PROJECT_TEMPLATES,
  STYLE_PRESETS,
} from '../data/presets';
import {
  downloadTextFile,
  fileToRawBase64,
  formatSegmentsToSrt,
  formatSegmentsToVtt,
} from '../utils/mediaUtils';

export interface EnhancedShot {
  shotNumber: number;
  title: string;
  durationSec: number;
  cameraAction: string;
  visualPrompt: string;
}

export type LeftDockSection = 'prompt' | 'links' | 'batch' | 'templates' | 'customize';

interface PromptAndSynthesisDockProps {
  activeSection: LeftDockSection;
  project: ProjectWorkspace;
  batchQueue: BatchRenderJob[];
  uiConfig: UIWorkspaceConfig;
  isSynthesizingVideo: boolean;
  isRunningBatch: boolean;
  onSelectSection: (section: LeftDockSection) => void;
  onUpdateProject: (updates: Partial<ProjectWorkspace>) => void;
  onSynthesizeVideoOmni: () => void;
  onSynthesizeKeyframeClip: () => void;
  onSynthesizeStoryboardSequence: (shots: EnhancedShot[]) => void;
  onLoadVideoLinkToTimeline: (videoUrl: string, titleHint?: string) => Promise<void>;
  onSyncCaptionsToTimeline: (segments: CaptionSegment[]) => void;
  onImportMediaFile: (file: File) => Promise<void>;
  onQueueBatchJob: (mode: 'video-omni' | 'keyframe-image', multiAspectPack?: boolean) => void;
  onRunBatchQueue: () => void;
  onRetryBatchJob: (jobId: string) => void;
  onRemoveBatchJob: (jobId: string) => void;
  onInsertBatchJobToTimeline: (job: BatchRenderJob) => void;
  onApplyTemplate: (template: ProjectTemplate, synthesizeImmediately: boolean) => void;
  onUpdateUiConfig: (updates: Partial<UIWorkspaceConfig>) => void;
}

export const PromptAndSynthesisDock: React.FC<PromptAndSynthesisDockProps> = ({
  activeSection,
  project,
  batchQueue,
  uiConfig,
  isSynthesizingVideo,
  isRunningBatch,
  onSelectSection,
  onUpdateProject,
  onSynthesizeVideoOmni,
  onSynthesizeKeyframeClip,
  onSynthesizeStoryboardSequence,
  onLoadVideoLinkToTimeline,
  onSyncCaptionsToTimeline,
  onImportMediaFile,
  onQueueBatchJob,
  onRunBatchQueue,
  onRetryBatchJob,
  onRemoveBatchJob,
  onInsertBatchJobToTimeline,
  onApplyTemplate,
  onUpdateUiConfig,
}) => {
  const [isEnhancingPrompt, setIsEnhancingPrompt] = useState(false);
  const [directorNotes, setDirectorNotes] = useState<{
    lensAndLighting?: string;
    recommendedLut?: string;
    shots?: EnhancedShot[];
  } | null>(null);
  const [enhanceError, setEnhanceError] = useState<string | null>(null);
  const [showAdvancedParams, setShowAdvancedParams] = useState(false);

  // Batch states
  const [batchFilter, setBatchFilter] = useState<'all' | 'queued' | 'completed'>('all');
  const [batchMode, setBatchMode] = useState<'keyframe-image' | 'video-omni'>('keyframe-image');

  // Video Link & Captions / Script Extractor states
  const [videoUrlInput, setVideoUrlInput] = useState(project.sourceVideoUrl || '');
  const [isExtractingScript, setIsExtractingScript] = useState(false);
  const [isLoadingLinkToTimeline, setIsLoadingLinkToTimeline] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [scriptViewMode, setScriptViewMode] = useState<'captions' | 'script'>('captions');
  const [copiedType, setCopiedType] = useState<'script' | 'srt' | 'vtt' | null>(null);

  const mediaTranscribeInputRef = useRef<HTMLInputElement>(null);

  const handleEnhanceWithAI = async () => {
    if (!project.promptDraft.trim()) return;
    setIsEnhancingPrompt(true);
    setEnhanceError(null);
    try {
      const response = await fetch('/api/prompt/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: project.promptDraft,
          stylePreset: project.selectedStyle,
          cameraMotion: project.selectedCameraMotion,
          aspectRatio: project.aspectRatio,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to enhance prompt');
      }
      if (data.enhancedPrompt) {
        onUpdateProject({
          promptDraft: data.enhancedPrompt,
          ...(data.negativePrompt ? { negativePrompt: data.negativePrompt } : {}),
        });
      }
      setDirectorNotes({
        lensAndLighting: data.lensAndLighting,
        recommendedLut: data.recommendedLut,
        shots: data.shots,
      });
    } catch (err: unknown) {
      setEnhanceError(err instanceof Error ? err.message : 'Prompt enhancement failed');
    } finally {
      setIsEnhancingPrompt(false);
    }
  };

  const handleKeyframeFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateProject({ keyframeImageUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  // Extract Captions & Script from Video URL
  const handleExtractFromUrl = async (alsoLoadVideo = false) => {
    const trimmedUrl = videoUrlInput.trim();
    if (!trimmedUrl) return;

    setExtractError(null);
    setIsExtractingScript(true);

    try {
      if (alsoLoadVideo) {
        setIsLoadingLinkToTimeline(true);
        await onLoadVideoLinkToTimeline(trimmedUrl).catch(() => {});
        setIsLoadingLinkToTimeline(false);
      }

      const response = await fetch('/api/video/extract-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoUrl: trimmedUrl,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to extract script and captions from video URL.');
      }

      const extracted: ExtractedVideoScript = {
        sourceUrl: trimmedUrl,
        title: data.title || 'Extracted Video Script',
        summary: data.summary || '',
        fullScript: data.fullScript || '',
        segments: Array.isArray(data.segments) ? data.segments : [],
      };

      onUpdateProject({
        sourceVideoUrl: trimmedUrl,
        extractedScript: extracted,
      });
    } catch (err: unknown) {
      setExtractError(
        err instanceof Error ? err.message : 'Failed to extract captions from link.'
      );
    } finally {
      setIsExtractingScript(false);
      setIsLoadingLinkToTimeline(false);
    }
  };

  // Extract Captions & Script from Uploaded Video or Audio File + Load to Timeline
  const handleExtractFromUploadedFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setExtractError(null);
    setIsExtractingScript(true);

    try {
      // Load onto timeline immediately so the user can play the video/audio
      await onImportMediaFile(file);

      if (file.size > 20 * 1024 * 1024) {
        throw new Error(
          'Video loaded to timeline! For direct caption transcription, please use files under 20MB or paste a public video link.'
        );
      }

      const { base64, mimeType } = await fileToRawBase64(file);
      const response = await fetch('/api/video/extract-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mediaBase64: base64,
          mimeType,
          titleHint: file.name.replace(/\.[^.]+$/, ''),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to transcribe uploaded media.');
      }

      const extracted: ExtractedVideoScript = {
        sourceUrl: file.name,
        title: data.title || file.name.replace(/\.[^.]+$/, ''),
        summary: data.summary || '',
        fullScript: data.fullScript || '',
        segments: Array.isArray(data.segments) ? data.segments : [],
      };

      onUpdateProject({
        extractedScript: extracted,
      });
    } catch (err: unknown) {
      setExtractError(
        err instanceof Error ? err.message : 'Could not transcribe media file.'
      );
    } finally {
      setIsExtractingScript(false);
    }
  };

  const handleLoadOnlyVideoUrl = async () => {
    const trimmedUrl = videoUrlInput.trim();
    if (!trimmedUrl) return;
    setExtractError(null);
    setIsLoadingLinkToTimeline(true);
    try {
      await onLoadVideoLinkToTimeline(trimmedUrl);
      onUpdateProject({ sourceVideoUrl: trimmedUrl });
    } catch (err: unknown) {
      setExtractError(
        err instanceof Error
          ? err.message
          : 'Could not load video stream directly. Use Extract Captions for web pages.'
      );
    } finally {
      setIsLoadingLinkToTimeline(false);
    }
  };

  const handleCopyText = async (text: string, kind: 'script' | 'srt' | 'vtt') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(kind);
      setTimeout(() => setCopiedType(null), 2000);
    } catch {
      // Fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedType(kind);
      setTimeout(() => setCopiedType(null), 2000);
    }
  };

  const handleUpdateCaptionText = (segId: string, newText: string) => {
    if (!project.extractedScript) return;
    const updatedSegments = project.extractedScript.segments.map((s) =>
      s.id === segId ? { ...s, text: newText } : s
    );
    onUpdateProject({
      extractedScript: {
        ...project.extractedScript,
        segments: updatedSegments,
        fullScript: updatedSegments.map((s) => s.text).join(' '),
      },
    });
  };

  const filteredBatchJobs = batchQueue.filter((j) => {
    if (batchFilter === 'queued') return j.status === 'queued' || j.status === 'synthesizing';
    if (batchFilter === 'completed') return j.status === 'completed';
    return true;
  });

  const activeScript = project.extractedScript;
  const srtFormatted = activeScript ? formatSegmentsToSrt(activeScript.segments) : '';
  const vttFormatted = activeScript ? formatSegmentsToVtt(activeScript.segments) : '';

  return (
    <aside className="w-full lg:w-96 shrink-0 bg-[#121418] lg:border-r border-slate-800/80 flex flex-col h-full select-none overflow-hidden">
      {/* Simplified 5-Mode Dock Switcher (Touch-Friendly) */}
      <div className="p-2 border-b border-slate-800/80 bg-[#0E1014] shrink-0">
        <div className="grid grid-cols-5 gap-1 p-1 bg-[#090A0D] rounded-lg border border-slate-800/70">
          <button
            type="button"
            onClick={() => onSelectSection('prompt')}
            className={`min-h-[40px] flex flex-col sm:flex-row items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSection === 'prompt'
                ? 'bg-slate-800 text-amber-400 shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5 shrink-0" />
            <span>Create</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectSection('links')}
            className={`min-h-[40px] flex flex-col sm:flex-row items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSection === 'links'
                ? 'bg-slate-800 text-amber-400 shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Captions className="w-3.5 h-3.5 shrink-0" />
            <span>Link/CC</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectSection('batch')}
            className={`min-h-[40px] flex flex-col sm:flex-row items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSection === 'batch'
                ? 'bg-slate-800 text-amber-400 shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>Batch ({batchQueue.length})</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectSection('templates')}
            className={`min-h-[40px] flex flex-col sm:flex-row items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSection === 'templates'
                ? 'bg-slate-800 text-amber-400 shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
            <span>Presets</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectSection('customize')}
            className={`min-h-[40px] flex flex-col sm:flex-row items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSection === 'customize'
                ? 'bg-slate-800 text-amber-400 shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5 shrink-0" />
            <span>Layout</span>
          </button>
        </div>
      </div>

      {/* SECTION 1: SIMPLIFIED AI PROMPT & ANIMATION SYNTHESIS */}
      {activeSection === 'prompt' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Scene Description Prompt Area */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-200">
                Scene & Motion Prompt
              </label>
              <button
                type="button"
                disabled={isEnhancingPrompt || !project.promptDraft.trim()}
                onClick={handleEnhanceWithAI}
                className="min-h-[34px] px-2.5 rounded-lg flex items-center gap-1 text-[11px] font-medium text-amber-400 hover:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-50 transition-colors"
              >
                <Sparkles className="w-3 h-3" />
                <span>{isEnhancingPrompt ? 'Enhancing...' : 'AI Enhance'}</span>
              </button>
            </div>
            <textarea
              rows={3}
              value={project.promptDraft}
              onChange={(e) => onUpdateProject({ promptDraft: e.target.value })}
              placeholder="Describe your video scene, subject action, lighting, and camera movement..."
              className="w-full bg-[#0B0C0E] border border-slate-800 rounded-xl p-3 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500 leading-relaxed resize-none"
            />
          </div>

          {enhanceError && (
            <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-300">
              {enhanceError}
            </div>
          )}

          {/* Primary Action Buttons RIGHT UP FRONT for fast mobile & desktop access */}
          <div className="space-y-2">
            <button
              type="button"
              disabled={isSynthesizingVideo || !project.promptDraft.trim()}
              onClick={onSynthesizeVideoOmni}
              className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 shadow-md transition-colors"
            >
              {isSynthesizingVideo ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Synthesizing Video...</span>
                </>
              ) : (
                <>
                  <Film className="w-4 h-4" />
                  <span>Generate AI Video Clip (Omni Flash)</span>
                </>
              )}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isSynthesizingVideo || !project.promptDraft.trim()}
                onClick={onSynthesizeKeyframeClip}
                className="min-h-[44px] py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />
                <span>Fast Keyframe</span>
              </button>

              <button
                type="button"
                disabled={!project.promptDraft.trim()}
                onClick={() => onQueueBatchJob(batchMode, false)}
                className="min-h-[44px] py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 text-amber-400" />
                <span>Add to Batch</span>
              </button>
            </div>
          </div>

          {/* Quick Style & Camera Selectors (Clean 2-row controls) */}
          <div className="p-3 bg-[#0B0C0E] rounded-xl border border-slate-800/80 space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                Visual Style Preset
              </label>
              <select
                value={project.selectedStyle}
                onChange={(e) =>
                  onUpdateProject({
                    selectedStyle: e.target.value as ProjectWorkspace['selectedStyle'],
                  })
                }
                className="w-full min-h-[42px] bg-[#121418] border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              >
                {STYLE_PRESETS.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.label} ({st.lensSpec})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Camera Motion
                </label>
                <select
                  value={project.selectedCameraMotion}
                  onChange={(e) =>
                    onUpdateProject({ selectedCameraMotion: e.target.value as CameraMotionType })
                  }
                  className="w-full min-h-[42px] bg-[#121418] border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                >
                  {CAMERA_MOTION_OPTIONS.map((cam) => (
                    <option key={cam.id} value={cam.id}>
                      {cam.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Duration
                </label>
                <select
                  value={project.targetClipDuration}
                  onChange={(e) => onUpdateProject({ targetClipDuration: e.target.value })}
                  className="w-full min-h-[42px] bg-[#121418] border border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500"
                >
                  <option value="5s">5 Seconds</option>
                  <option value="8s">8 Seconds</option>
                  <option value="10s">10 Seconds</option>
                  <option value="15s">15 Seconds</option>
                </select>
              </div>
            </div>
          </div>

          {/* Collapsible Advanced Format & Reference Image Settings */}
          <div className="rounded-xl border border-slate-800/80 bg-[#0B0C0E] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvancedParams((prev) => !prev)}
              className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-slate-300 hover:text-white transition-colors"
            >
              <span>Format, Resolution & Reference Image</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] text-slate-400">
                  {project.aspectRatio} · {project.resolution.toUpperCase()} · {project.fps}fps
                </span>
                {showAdvancedParams ? (
                  <ChevronUp className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                )}
              </div>
            </button>

            {showAdvancedParams && (
              <div className="p-3.5 pt-1 border-t border-slate-800/70 space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Aspect Ratio</label>
                    <select
                      value={project.aspectRatio}
                      onChange={(e) =>
                        onUpdateProject({ aspectRatio: e.target.value as AspectRatioOption })
                      }
                      className="w-full min-h-[40px] bg-[#121418] border border-slate-800 rounded-lg px-2 py-1.5 text-xs font-mono text-slate-200"
                    >
                      <option value="16:9">16:9 Wide</option>
                      <option value="9:16">9:16 Social</option>
                      <option value="21:9">21:9 Scope</option>
                      <option value="1:1">1:1 Square</option>
                      <option value="4:5">4:5 Feed</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Resolution</label>
                    <select
                      value={project.resolution}
                      onChange={(e) =>
                        onUpdateProject({ resolution: e.target.value as ResolutionOption })
                      }
                      className="w-full min-h-[40px] bg-[#121418] border border-slate-800 rounded-lg px-2 py-1.5 text-xs font-mono uppercase text-slate-200"
                    >
                      <option value="720p">720p HD</option>
                      <option value="1080p">1080p FHD</option>
                      <option value="4k">4K UHD</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Frame Rate</label>
                    <select
                      value={project.fps}
                      onChange={(e) =>
                        onUpdateProject({ fps: Number(e.target.value) as 24 | 30 | 60 })
                      }
                      className="w-full min-h-[40px] bg-[#121418] border border-slate-800 rounded-lg px-2 py-1.5 text-xs font-mono text-slate-200"
                    >
                      <option value={24}>24 fps</option>
                      <option value={30}>30 fps</option>
                      <option value={60}>60 fps</option>
                    </select>
                  </div>
                </div>

                {/* Image-to-Video Starting Keyframe Reference */}
                <div className="pt-2 border-t border-slate-800/70 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-300">
                      Starting Frame (Image-to-Video)
                    </span>
                    <div className="flex items-center gap-2">
                      {project.keyframeImageUrl && (
                        <button
                          type="button"
                          onClick={() => onUpdateProject({ keyframeImageUrl: undefined })}
                          className="text-[11px] text-slate-400 hover:text-rose-400 flex items-center gap-0.5"
                        >
                          <X className="w-3 h-3" />
                          <span>Clear</span>
                        </button>
                      )}
                      <label className="text-[11px] text-amber-400 hover:text-amber-300 cursor-pointer font-medium flex items-center gap-1">
                        <Upload className="w-3 h-3" />
                        <span>Upload Image</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleKeyframeFileUpload}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                  {project.keyframeImageUrl && (
                    <div className="relative h-20 rounded-lg overflow-hidden border border-amber-500/40 bg-slate-950">
                      <img
                        src={project.keyframeImageUrl}
                        alt="Starting Keyframe"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* AI Director Storyboard Breakdown */}
          {directorNotes && (
            <div className="p-3 bg-[#0B0C0E] rounded-xl border border-amber-500/30 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-amber-300">
                  AI 3-Shot Storyboard Plan
                </span>
                {directorNotes.shots && directorNotes.shots.length > 0 && (
                  <button
                    type="button"
                    disabled={isSynthesizingVideo}
                    onClick={() => onSynthesizeStoryboardSequence(directorNotes.shots!)}
                    className="text-[11px] font-medium text-emerald-400 hover:text-emerald-300 underline disabled:opacity-50"
                  >
                    + Generate All {directorNotes.shots.length} Shots
                  </button>
                )}
              </div>
              {directorNotes.shots && (
                <div className="space-y-1.5">
                  {directorNotes.shots.map((s) => (
                    <div
                      key={s.shotNumber}
                      className="p-2 rounded bg-[#121418] border border-slate-800/80 text-[11px]"
                    >
                      <div className="flex justify-between font-medium text-slate-200">
                        <span>
                          0{s.shotNumber}. {s.title}
                        </span>
                        <span className="font-mono text-amber-400">
                          {s.durationSec}s · {s.cameraAction}
                        </span>
                      </div>
                      <p className="text-slate-400 text-[10px] mt-0.5 line-clamp-2">
                        {s.visualPrompt}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: FULL VIDEO LINK UPLOADER & CAPTIONS / SCRIPT EXTRACTOR */}
      {activeSection === 'links' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div>
            <h3 className="text-xs font-semibold text-slate-100">
              Video Link & Caption / Script Extractor
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Paste a video link or upload a video file to load into the timeline and extract its full script and timed captions for copy or download.
            </p>
          </div>

          {/* Video Link Input Card */}
          <div className="p-3.5 bg-[#0B0C0E] rounded-xl border border-slate-800/90 space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1.5">
                Full Video URL (Direct MP4/WebM, YouTube, Vimeo, or Web Link)
              </label>
              <div className="relative flex items-center">
                <Link2 className="w-4 h-4 text-slate-500 absolute left-3 pointer-events-none" />
                <input
                  type="url"
                  value={videoUrlInput}
                  onChange={(e) => setVideoUrlInput(e.target.value)}
                  placeholder="https://example.com/video.mp4 or YouTube/video URL..."
                  className="w-full min-h-[42px] pl-9 pr-8 py-2 bg-[#121418] border border-slate-800 rounded-lg text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
                {videoUrlInput && (
                  <button
                    type="button"
                    onClick={() => setVideoUrlInput('')}
                    className="absolute right-2.5 text-slate-500 hover:text-slate-300"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={isExtractingScript || !videoUrlInput.trim()}
                onClick={() => handleExtractFromUrl(true)}
                className="w-full min-h-[44px] py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors shadow-sm"
              >
                {isExtractingScript ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Extracting Captions & Script...</span>
                  </>
                ) : (
                  <>
                    <Captions className="w-4 h-4" />
                    <span>Load Link & Extract Captions / Script</span>
                  </>
                )}
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isLoadingLinkToTimeline || !videoUrlInput.trim()}
                  onClick={handleLoadOnlyVideoUrl}
                  className="min-h-[42px] py-2 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  {isLoadingLinkToTimeline ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                  ) : (
                    <Film className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  <span>Load to V1 Only</span>
                </button>

                <input
                  ref={mediaTranscribeInputRef}
                  type="file"
                  accept="video/*,audio/*"
                  onChange={handleExtractFromUploadedFile}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isExtractingScript}
                  onClick={() => mediaTranscribeInputRef.current?.click()}
                  className="min-h-[42px] py-2 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Upload File & Extract</span>
                </button>
              </div>
            </div>

            {extractError && (
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-300 flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{extractError}</span>
              </div>
            )}
          </div>

          {/* Extracted Script & Captions Results */}
          {activeScript ? (
            <div className="space-y-3">
              {/* Header + Summary */}
              <div className="p-3 bg-[#0B0C0E] rounded-xl border border-slate-800/90 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-white truncate">
                    {activeScript.title}
                  </h4>
                  <span className="font-mono text-[10px] text-amber-400 shrink-0">
                    {activeScript.segments.length} cues
                  </span>
                </div>
                {activeScript.summary && (
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {activeScript.summary}
                  </p>
                )}

                {/* 1-Tap Timeline Sync & AI Prompt Transfer */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={activeScript.segments.length === 0}
                    onClick={() => onSyncCaptionsToTimeline(activeScript.segments)}
                    className="min-h-[38px] py-1.5 px-2.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Captions className="w-3.5 h-3.5" />
                    <span>Sync CC to Track V2</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onUpdateProject({ promptDraft: activeScript.fullScript });
                      onSelectSection('prompt');
                    }}
                    className="min-h-[38px] py-1.5 px-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Use as AI Prompt</span>
                  </button>
                </div>
              </div>

              {/* Copy & Download Action Bar */}
              <div className="p-3 bg-[#0B0C0E] rounded-xl border border-slate-800/90 space-y-2.5">
                <div className="text-[11px] font-semibold text-slate-300">
                  Copy or Download Captions & Script
                </div>

                {/* Copy Buttons */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyText(activeScript.fullScript, 'script')}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {copiedType === 'script' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400">Copied Script!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-amber-400" />
                        <span>Copy Full Script</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopyText(srtFormatted, 'srt')}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {copiedType === 'srt' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400">Copied SRT!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Copy SRT Captions</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Download Buttons (.TXT, .SRT, .VTT) */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        activeScript.fullScript,
                        `${activeScript.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-script.txt`
                      )
                    }
                    className="min-h-[38px] px-2 py-1.5 rounded-lg bg-[#121418] hover:bg-slate-800 border border-slate-800 text-[11px] font-mono text-slate-200 flex items-center justify-center gap-1 transition-colors"
                  >
                    <Download className="w-3 h-3 text-amber-400" />
                    <span>.TXT</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        srtFormatted,
                        `${activeScript.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-captions.srt`
                      )
                    }
                    className="min-h-[38px] px-2 py-1.5 rounded-lg bg-[#121418] hover:bg-slate-800 border border-slate-800 text-[11px] font-mono text-slate-200 flex items-center justify-center gap-1 transition-colors"
                  >
                    <Download className="w-3 h-3 text-cyan-400" />
                    <span>.SRT</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        vttFormatted,
                        `${activeScript.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-captions.vtt`,
                        'text/vtt;charset=utf-8'
                      )
                    }
                    className="min-h-[38px] px-2 py-1.5 rounded-lg bg-[#121418] hover:bg-slate-800 border border-slate-800 text-[11px] font-mono text-slate-200 flex items-center justify-center gap-1 transition-colors"
                  >
                    <Download className="w-3 h-3 text-emerald-400" />
                    <span>.VTT</span>
                  </button>
                </div>
              </div>

              {/* View Mode Toggle: Timed Captions vs Full Script */}
              <div className="flex items-center gap-1 p-1 bg-[#090A0D] rounded-lg border border-slate-800">
                <button
                  type="button"
                  onClick={() => setScriptViewMode('captions')}
                  className={`flex-1 min-h-[36px] py-1 text-xs font-medium rounded flex items-center justify-center gap-1.5 transition-colors ${
                    scriptViewMode === 'captions'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Captions className="w-3.5 h-3.5" />
                  <span>Timed Captions ({activeScript.segments.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScriptViewMode('script')}
                  className={`flex-1 min-h-[36px] py-1 text-xs font-medium rounded flex items-center justify-center gap-1.5 transition-colors ${
                    scriptViewMode === 'script'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Full Script</span>
                </button>
              </div>

              {scriptViewMode === 'captions' ? (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {activeScript.segments.map((seg) => (
                    <div
                      key={seg.id}
                      className="p-2.5 rounded-lg bg-[#0B0C0E] border border-slate-800/80 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-amber-400">
                        <span>
                          {seg.startTime.toFixed(1)}s → {seg.endTime.toFixed(1)}s
                        </span>
                      </div>
                      <input
                        type="text"
                        value={seg.text}
                        onChange={(e) => handleUpdateCaptionText(seg.id, e.target.value)}
                        className="w-full bg-[#121418] border border-slate-800/90 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div>
                  <textarea
                    rows={8}
                    value={activeScript.fullScript}
                    onChange={(e) =>
                      onUpdateProject({
                        extractedScript: {
                          ...activeScript,
                          fullScript: e.target.value,
                        },
                      })
                    }
                    className="w-full bg-[#0B0C0E] border border-slate-800 rounded-xl p-3 text-xs text-slate-100 leading-relaxed focus:outline-none focus:border-amber-500 resize-y"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="p-5 rounded-xl bg-[#0B0C0E] border border-dashed border-slate-800 text-center space-y-2">
              <Captions className="w-6 h-6 text-slate-600 mx-auto" />
              <p className="text-xs font-semibold text-slate-200">
                No Video Script Extracted Yet
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Paste any video URL above or upload a video/audio file to transcribe spoken dialogue into editable SRT/VTT captions and a downloadable script.
              </p>
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: SIMULTANEOUS MULTI-PROJECT BATCH PROCESSOR */}
      {activeSection === 'batch' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-slate-100">Batch Render Queue</h3>
              <p className="text-[11px] text-slate-400">
                Multi-project & social pack synthesis
              </p>
            </div>
            <button
              type="button"
              disabled={isRunningBatch || !batchQueue.some((j) => j.status === 'queued')}
              onClick={onRunBatchQueue}
              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              {isRunningBatch ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Running...</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Run Queued</span>
                </>
              )}
            </button>
          </div>

          <div className="p-3 bg-[#0B0C0E] rounded-xl border border-slate-800/90 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-medium">Synthesis Engine</span>
              <select
                value={batchMode}
                onChange={(e) => setBatchMode(e.target.value as 'keyframe-image' | 'video-omni')}
                className="bg-[#121418] border border-slate-800 rounded px-2 py-1 text-xs text-slate-200"
              >
                <option value="keyframe-image">Fast Keyframe Image</option>
                <option value="video-omni">Full MP4 Video (Omni)</option>
              </select>
            </div>

            <button
              type="button"
              disabled={!project.promptDraft.trim()}
              onClick={() => onQueueBatchJob(batchMode, true)}
              className="w-full min-h-[42px] py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-100 font-medium flex items-center justify-center gap-2 transition-colors"
            >
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              <span>+ Queue Social Pack (16:9 + 9:16 + 1:1)</span>
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#090A0D] rounded-lg border border-slate-800">
            {(['all', 'queued', 'completed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setBatchFilter(st)}
                className={`flex-1 min-h-[36px] py-1 text-xs font-medium rounded capitalize transition-colors ${
                  batchFilter === st
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          {filteredBatchJobs.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#0B0C0E] border border-dashed border-slate-800 text-center space-y-2.5">
              <Layers className="w-6 h-6 text-slate-600 mx-auto" />
              <div>
                <p className="text-xs font-semibold text-slate-200">No Batch Jobs Queued</p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Enter a prompt in the Create tab and queue shots or social packs for batch rendering.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectSection('prompt')}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-amber-300 transition-colors"
              >
                Go to Create Tab
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredBatchJobs.map((job) => (
                <div
                  key={job.id}
                  className="p-3 rounded-xl bg-[#0B0C0E] border border-slate-800/90 space-y-2"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-200 truncate">{job.projectName}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-slate-400">
                        {job.aspectRatio} · {job.resolution}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveBatchJob(job.id)}
                        title="Remove Batch Job"
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-400 line-clamp-2">{job.prompt}</p>

                  {job.status === 'completed' && job.resultThumbnailUrl && (
                    <div className="h-24 rounded-lg overflow-hidden bg-slate-950 border border-slate-800">
                      <img
                        src={job.resultThumbnailUrl}
                        alt={job.projectName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}

                  <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${job.progress}%` }}
                      className={`h-full transition-all duration-300 ${
                        job.status === 'completed'
                          ? 'bg-emerald-400'
                          : job.status === 'failed'
                          ? 'bg-rose-500'
                          : 'bg-amber-400'
                      }`}
                    />
                  </div>

                  {job.errorMessage && (
                    <p className="text-[11px] text-rose-400 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{job.errorMessage}</span>
                    </p>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-1.5 text-[11px]">
                      {job.status === 'completed' ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="text-emerald-400 font-medium">Completed</span>
                        </>
                      ) : job.status === 'synthesizing' ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin" />
                          <span className="text-amber-300">Synthesizing...</span>
                        </>
                      ) : job.status === 'failed' ? (
                        <button
                          type="button"
                          onClick={() => onRetryBatchJob(job.id)}
                          className="flex items-center gap-1 text-amber-400 hover:text-amber-300 font-medium"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Retry</span>
                        </button>
                      ) : (
                        <>
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span className="text-slate-400 capitalize">{job.status}</span>
                        </>
                      )}
                    </div>

                    {job.status === 'completed' && (
                      <button
                        type="button"
                        onClick={() => onInsertBatchJobToTimeline(job)}
                        className="min-h-[34px] px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 text-[11px] font-medium transition-colors"
                      >
                        + Insert to V1
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION 4: PROJECT TEMPLATES */}
      {activeSection === 'templates' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          <div>
            <h3 className="text-xs font-semibold text-slate-100">Studio Optical Blueprints</h3>
            <p className="text-[11px] text-slate-400">
              One-tap presets for aspect ratio, film LUT grade, camera rig, and prompt
            </p>
          </div>

          {PROJECT_TEMPLATES.map((tpl) => (
            <div
              key={tpl.id}
              className="rounded-xl bg-[#0B0C0E] border border-slate-800/90 overflow-hidden group"
            >
              <div className="relative h-28 overflow-hidden bg-slate-900">
                <img
                  src={tpl.thumbnailUrl}
                  alt={tpl.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent flex flex-col justify-end p-3">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-amber-300">
                    <span>{tpl.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{tpl.resolution.toUpperCase()}</span>
                    <span aria-hidden="true">·</span>
                    <span>{tpl.fps}fps</span>
                  </div>
                  <h4 className="text-sm font-semibold text-white">{tpl.title}</h4>
                </div>
              </div>
              <div className="p-3 space-y-2.5">
                <p className="text-xs text-slate-400 leading-relaxed">{tpl.description}</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onApplyTemplate(tpl, false)}
                    className="min-h-[40px] py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-xs transition-colors"
                  >
                    Load Preset
                  </button>
                  <button
                    type="button"
                    disabled={isSynthesizingVideo}
                    onClick={() => onApplyTemplate(tpl, true)}
                    className="min-h-[40px] py-1.5 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs transition-colors"
                  >
                    Load & Generate
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SECTION 5: CUSTOMIZABLE WORKSPACE PREFERENCES */}
      {activeSection === 'customize' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          <div>
            <h3 className="text-xs font-semibold text-slate-100">
              Customizable Workstation Layout
            </h3>
            <p className="text-[11px] text-slate-400">
              Tailor panels, scopes, and timeline density
            </p>
          </div>

          <div className="space-y-2">
            <label className="block text-[11px] font-medium text-slate-400">
              Workspace Layout Preset
            </label>
            {(
              [
                {
                  id: 'standard-nle',
                  name: 'Standard NLE Workstation',
                  desc: 'Balanced Create Dock + Monitor + Grade/Audio Inspector + Timeline',
                },
                {
                  id: 'synthesis-focus',
                  name: 'AI Prompt & Synthesis Focus',
                  desc: 'Maximizes Prompt Dock & Monitor by collapsing Right Inspector',
                },
                {
                  id: 'colorist-suite',
                  name: 'DI Colorist & Scopes Suite',
                  desc: 'Enables live RGB Parade scopes and focuses Color Grading',
                },
                {
                  id: 'audio-mastering',
                  name: 'Audio Mixing & Voiceover Suite',
                  desc: 'Expands timeline height and opens Audio Console',
                },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onUpdateUiConfig({ layoutPreset: preset.id })}
                className={`w-full text-left p-2.5 rounded-xl border transition-colors ${
                  uiConfig.layoutPreset === preset.id
                    ? 'bg-amber-500/10 border-amber-500/50 text-white'
                    : 'bg-[#0B0C0E] border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">{preset.name}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{preset.desc}</div>
              </button>
            ))}
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <label className="block text-[11px] font-medium text-slate-400">
              Monitor Overlays & Panels
            </label>

            {[
              {
                key: 'showRightInspector' as const,
                label: 'Show Right Grade / Audio Inspector (Desktop)',
              },
              {
                key: 'showScopesOverlay' as const,
                label: 'Show Live RGB Parade Waveform Scope',
              },
              {
                key: 'showSafeGuides' as const,
                label: 'Show Broadcast Safe Area Guides',
              },
            ].map((toggle) => (
              <label
                key={toggle.key}
                className="flex items-center justify-between min-h-[44px] p-2.5 rounded-lg bg-[#0B0C0E] border border-slate-800/80 cursor-pointer"
              >
                <span className="text-xs text-slate-200">{toggle.label}</span>
                <input
                  type="checkbox"
                  checked={uiConfig[toggle.key]}
                  onChange={(e) => onUpdateUiConfig({ [toggle.key]: e.target.checked })}
                  className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
                />
              </label>
            ))}
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <label className="block text-[11px] font-medium text-slate-400">
              Timeline Vertical Density
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(['compact', 'standard', 'expanded'] as const).map((density) => (
                <button
                  key={density}
                  type="button"
                  onClick={() => onUpdateUiConfig({ timelineDensity: density })}
                  className={`min-h-[40px] py-1.5 px-2 rounded-lg border text-xs font-medium capitalize transition-colors ${
                    uiConfig.timelineDensity === density
                      ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                      : 'bg-[#0B0C0E] border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {density}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
