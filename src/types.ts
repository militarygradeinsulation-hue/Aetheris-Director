export type AspectRatioOption = '16:9' | '9:16' | '1:1' | '21:9' | '4:5';
export type ResolutionOption = '720p' | '1080p' | '4k';
export type FrameRateOption = 24 | 30 | 60;

export type CameraMotionType =
  | 'static-lock'
  | 'dolly-in'
  | 'dolly-out'
  | 'pan-right'
  | 'pan-left'
  | 'crane-up'
  | 'orbital-track'
  | 'handheld-cinema';

export type AnimationStylePreset =
  | '35mm Anamorphic Film'
  | 'Cyberpunk Rain Noir'
  | 'Natural Documentary 8K'
  | 'Stop-Motion Claymation'
  | 'Cel-Shaded Anime'
  | 'Architectural Minimalist'
  | 'Macro Commercial Studio';

export interface ColorGradeSettings {
  lutPreset: string;
  temperature: number; // -100 to 100
  tint: number; // -100 to 100
  exposure: number; // -50 to 50
  contrast: number; // -50 to 50
  saturation: number; // -100 to 100
  liftR: number; // -50 to 50
  liftG: number;
  liftB: number;
  gammaR: number;
  gammaG: number;
  gammaB: number;
  gainR: number;
  gainG: number;
  gainB: number;
  filmGrain: number; // 0 to 100
  halation: number; // 0 to 100
  vignette: number; // 0 to 100
}

export interface AudioTrackChannel {
  id: string;
  name: string;
  role: 'voiceover' | 'score' | 'sfx' | 'master';
  volumeDb: number; // -60 to +6
  pan: number; // -50 (L) to +50 (R)
  eqLow: number; // -12 to +12 dB
  eqMid: number; // -12 to +12 dB
  eqHigh: number; // -12 to +12 dB
  compressorThreshold: number; // -40 to 0 dB
  duckingEnabled: boolean;
  muted: boolean;
  solo: boolean;
}

export interface TimelineClip {
  id: string;
  trackId: 'V1' | 'V2' | 'FX1' | 'A1' | 'A2';
  title: string;
  type: 'video' | 'image-motion' | 'title-overlay' | 'color-lut' | 'audio-vo' | 'audio-score';
  startTime: number; // in seconds
  duration: number; // in seconds
  mediaOffset?: number; // in-point offset in seconds (when a clip is razor-split/cut)
  sourceDuration?: number; // original full duration before cuts or speed changes
  prompt?: string;
  thumbnailUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  muted?: boolean;
  audioDetached?: boolean;
  cameraMotion: CameraMotionType;
  motionSpeed: number; // 0.25 (slow) to 4.0 (fast)
  stylePreset: AnimationStylePreset;
  overlayText?: string;
  overlaySubtext?: string;
  interactionId?: string;
  waveformPeaks?: number[];
}

export interface TimelineTrack {
  id: 'V1' | 'V2' | 'FX1' | 'A1' | 'A2';
  label: string;
  kind: 'video' | 'overlay' | 'fx' | 'audio';
  muted: boolean;
  solo: boolean;
  locked: boolean;
  heightPx: number;
}

export interface CaptionSegment {
  id: string;
  startTime: number; // in seconds
  endTime: number; // in seconds
  text: string;
}

export interface ExtractedVideoScript {
  sourceUrl: string;
  title: string;
  summary: string;
  fullScript: string;
  segments: CaptionSegment[];
}

export interface ProjectWorkspace {
  id: string;
  name: string;
  aspectRatio: AspectRatioOption;
  resolution: ResolutionOption;
  fps: FrameRateOption;
  durationSeconds: number;
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  colorGrade: ColorGradeSettings;
  audioChannels: AudioTrackChannel[];
  promptDraft: string;
  negativePrompt: string;
  selectedStyle: AnimationStylePreset;
  selectedCameraMotion: CameraMotionType;
  motionIntensity: number; // 1 to 100
  targetClipDuration: string; // '5s' | '8s' | '10s' | '15s'
  keyframeImageUrl?: string;
  sourceVideoUrl?: string;
  extractedScript?: ExtractedVideoScript;
}

export interface BatchRenderJob {
  id: string;
  projectId: string;
  projectName: string;
  prompt: string;
  stylePreset: AnimationStylePreset;
  cameraMotion: CameraMotionType;
  aspectRatio: AspectRatioOption;
  resolution: ResolutionOption;
  duration: string;
  mode: 'video-omni' | 'keyframe-image';
  status: 'queued' | 'synthesizing' | 'completed' | 'failed';
  progress: number;
  createdAt: string;
  resultVideoUrl?: string;
  resultThumbnailUrl?: string;
  interactionId?: string;
  errorMessage?: string;
}

export interface ProjectTemplate {
  id: string;
  title: string;
  category: string;
  aspectRatio: AspectRatioOption;
  resolution: ResolutionOption;
  fps: FrameRateOption;
  description: string;
  thumbnailUrl: string;
  defaultPrompt: string;
  stylePreset: AnimationStylePreset;
  cameraMotion: CameraMotionType;
  colorGrade: ColorGradeSettings;
  clips: TimelineClip[];
}

export interface UIWorkspaceConfig {
  layoutPreset: 'standard-nle' | 'synthesis-focus' | 'colorist-suite' | 'audio-mastering';
  showLeftDock: boolean;
  showRightInspector: boolean;
  showScopesOverlay: boolean;
  showSafeGuides: boolean;
  timelineDensity: 'compact' | 'standard' | 'expanded';
  accentColor: 'amber' | 'cyan' | 'emerald' | 'crimson';
  themeMode: 'dark' | 'light';
}

