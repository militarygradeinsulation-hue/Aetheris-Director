import React, { useRef, useState } from 'react';
import {
  AudioWaveform,
  Camera,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Mic,
  Music,
  Palette,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Unlink,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import {
  AnimationStylePreset,
  AudioTrackChannel,
  CameraMotionType,
  ColorGradeSettings,
  ProjectWorkspace,
  TimelineClip,
} from '../types';
import { CAMERA_MOTION_OPTIONS, LUT_PRESETS, STYLE_PRESETS } from '../data/presets';
import { analyzeAudioUrl } from '../utils/mediaUtils';

interface ColorAndAudioInspectorProps {
  project: ProjectWorkspace;
  selectedClip: TimelineClip | undefined;
  activeTab: 'color' | 'audio' | 'clip';
  isPlaying: boolean;
  currentTime: number;
  onSelectTab: (tab: 'color' | 'audio' | 'clip') => void;
  onUpdateColorGrade: (updates: Partial<ColorGradeSettings>) => void;
  onResetColorGrade: () => void;
  onUpdateAudioChannel: (channelId: string, updates: Partial<AudioTrackChannel>) => void;
  onUpdateClip: (clipId: string, updates: Partial<TimelineClip>) => void;
  onDeleteClip: (clipId: string) => void;
  onToggleMuteClip: (clipId: string) => void;
  onDetachAudioFromClip: (clipId: string, targetTrack?: 'A1' | 'A2') => void;
  onExtendClipWithAI: (clip: TimelineClip) => void;
  onAddVoiceoverClip: (
    audioUrl: string,
    scriptText: string,
    voiceName: string,
    durationSeconds: number,
    waveformPeaks: number[]
  ) => void;
  onAddMusicClip: (
    audioUrl: string,
    title: string,
    durationSeconds: number,
    waveformPeaks: number[]
  ) => void;
}

export const ColorAndAudioInspector: React.FC<ColorAndAudioInspectorProps> = ({
  project,
  selectedClip,
  activeTab,
  isPlaying,
  currentTime,
  onSelectTab,
  onUpdateColorGrade,
  onResetColorGrade,
  onUpdateAudioChannel,
  onUpdateClip,
  onDeleteClip,
  onToggleMuteClip,
  onDetachAudioFromClip,
  onExtendClipWithAI,
  onAddVoiceoverClip,
  onAddMusicClip,
}) => {
  const [voScript, setVoScript] = useState('');
  const [voVoice, setVoVoice] = useState<'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'>('Kore');
  const [isGeneratingVo, setIsGeneratingVo] = useState(false);
  const [voError, setVoError] = useState<string | null>(null);
  const [lastVoClip, setLastVoClip] = useState<{ url: string; title: string } | null>(null);

  const [musicPrompt, setMusicPrompt] = useState('');
  const [isGeneratingMusic, setIsGeneratingMusic] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);
  const [lastMusicClip, setLastMusicClip] = useState<{ url: string; title: string } | null>(null);

  const [showProColorTools, setShowProColorTools] = useState(false);
  const [showAdvancedEq, setShowAdvancedEq] = useState(false);

  const audioFileInputRef = useRef<HTMLInputElement>(null);

  const handleSynthesizeVoiceover = async () => {
    if (!voScript.trim()) return;
    setIsGeneratingVo(true);
    setVoError(null);
    try {
      const response = await fetch('/api/audio/voiceover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: voScript.trim(),
          voice: voVoice,
          style: 'Cinematic film narrator, warm resonant delivery',
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Voiceover synthesis failed');
      }
      if (data.audioUrl) {
        const analysis = await analyzeAudioUrl(data.audioUrl, 24);
        const clipTitle = `VO (${voVoice}) · ${voScript.trim().slice(0, 18)}`;
        onAddVoiceoverClip(
          data.audioUrl,
          voScript.trim(),
          voVoice,
          analysis.durationSeconds,
          analysis.waveformPeaks
        );
        setLastVoClip({ url: data.audioUrl, title: clipTitle });
        setVoScript('');
      }
    } catch (err: unknown) {
      setVoError(err instanceof Error ? err.message : 'Unable to generate voiceover');
    } finally {
      setIsGeneratingVo(false);
    }
  };

  const handleSynthesizeMusicScore = async () => {
    if (!musicPrompt.trim()) return;
    setIsGeneratingMusic(true);
    setMusicError(null);
    try {
      const response = await fetch('/api/audio/music', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: musicPrompt.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Music score synthesis failed');
      }
      if (data.audioUrl) {
        const analysis = await analyzeAudioUrl(data.audioUrl, 24);
        const scoreTitle = `AI Score · ${musicPrompt.trim().slice(0, 22)}`;
        onAddMusicClip(
          data.audioUrl,
          scoreTitle,
          analysis.durationSeconds,
          analysis.waveformPeaks
        );
        setLastMusicClip({ url: data.audioUrl, title: scoreTitle });
        setMusicPrompt('');
      }
    } catch (err: unknown) {
      setMusicError(err instanceof Error ? err.message : 'Unable to generate music score');
    } finally {
      setIsGeneratingMusic(false);
    }
  };

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const objectUrl = URL.createObjectURL(file);
      const analysis = await analyzeAudioUrl(objectUrl, 24);
      onAddMusicClip(
        objectUrl,
        file.name.replace(/\.[^.]+$/, ''),
        analysis.durationSeconds,
        analysis.waveformPeaks
      );
    } catch (err: unknown) {
      setMusicError(err instanceof Error ? err.message : 'Failed to decode uploaded audio file');
    } finally {
      e.target.value = '';
    }
  };

  const updateWheelFromPoint = (
    wheel: 'lift' | 'gamma' | 'gain',
    clientX: number,
    clientY: number,
    rect: DOMRect
  ) => {
    const relX = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width - 0.5) * 2));
    const relY = Math.max(-1, Math.min(1, ((clientY - rect.top) / rect.height - 0.5) * 2));
    const rShift = Math.round(relX * 35);
    const bShift = Math.round(relY * 35);
    const gShift = Math.round((-relX - relY) * 18);

    if (wheel === 'lift') {
      onUpdateColorGrade({ liftR: rShift, liftG: gShift, liftB: bShift });
    } else if (wheel === 'gamma') {
      onUpdateColorGrade({ gammaR: rShift, gammaG: gShift, gammaB: bShift });
    } else {
      onUpdateColorGrade({ gainR: rShift, gainG: gShift, gainB: bShift });
    }
  };

  const getChannelMeterHeight = (ch: AudioTrackChannel): number => {
    if (ch.muted || !isPlaying) return 0;
    const gainScale = Math.pow(10, ch.volumeDb / 40);

    if (ch.id === 'A1' || ch.id === 'A2') {
      const activeAudioClip = project.clips.find(
        (c) =>
          c.trackId === ch.id &&
          !c.muted &&
          currentTime >= c.startTime &&
          currentTime < c.startTime + c.duration
      );
      if (!activeAudioClip || !activeAudioClip.waveformPeaks?.length) return 0;
      const progress = (currentTime - activeAudioClip.startTime) / Math.max(0.1, activeAudioClip.duration);
      const idx = Math.min(
        activeAudioClip.waveformPeaks.length - 1,
        Math.floor(progress * activeAudioClip.waveformPeaks.length)
      );
      return Math.max(0, Math.min(98, Math.round(activeAudioClip.waveformPeaks[idx] * gainScale)));
    }

    if (ch.id === 'MASTER') {
      const a1 = project.audioChannels.find((c) => c.id === 'A1');
      const a2 = project.audioChannels.find((c) => c.id === 'A2');
      const m1 = a1 ? getChannelMeterHeight(a1) : 0;
      const m2 = a2 ? getChannelMeterHeight(a2) : 0;
      return Math.max(0, Math.min(98, Math.round(Math.max(m1, m2) * gainScale)));
    }

    return 0;
  };

  const { colorGrade } = project;

  return (
    <aside className="w-full lg:w-88 shrink-0 bg-[#121418] lg:border-l border-slate-800/80 flex flex-col h-full select-none overflow-hidden">
      {/* Segmented Inspector Mode Tabs */}
      <div className="p-2 border-b border-slate-800/80 bg-[#0E1014] shrink-0">
        <div className="grid grid-cols-3 gap-1 p-1 bg-[#090A0D] rounded-lg border border-slate-800/70">
          <button
            type="button"
            onClick={() => onSelectTab('color')}
            className={`min-h-[40px] flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'color'
                ? 'bg-slate-800 text-amber-400 shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            <span>Color</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('audio')}
            className={`min-h-[40px] flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'audio'
                ? 'bg-slate-800 text-amber-400 shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <AudioWaveform className="w-3.5 h-3.5" />
            <span>Audio & VO</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('clip')}
            className={`min-h-[40px] flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'clip'
                ? 'bg-slate-800 text-amber-400 shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Clip Edit</span>
          </button>
        </div>
      </div>

      {/* Tab 1: Simplified Color Grading + Expandable 3-Way Wheels & Film Optics */}
      {activeTab === 'color' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-slate-200">Color Grade & Film Look</h3>
              <p className="text-[11px] text-slate-400">Real-time LUTs & optical adjustments</p>
            </div>
            <button
              type="button"
              onClick={onResetColorGrade}
              title="Reset Color Grade to Neutral"
              className="min-h-[36px] flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-800 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>

          {/* LUT Preset Selector */}
          <div className="p-3 bg-[#0B0C0E] rounded-xl border border-slate-800/80 space-y-2">
            <label className="block text-[11px] font-medium text-slate-300">
              Master Print Film LUT Preset
            </label>
            <select
              value={colorGrade.lutPreset}
              onChange={(e) => {
                const found = LUT_PRESETS.find((l) => l.name === e.target.value);
                if (found) onUpdateColorGrade(found.settings);
              }}
              className="w-full min-h-[42px] bg-[#121418] border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
            >
              {LUT_PRESETS.map((lut) => (
                <option key={lut.name} value={lut.name}>
                  {lut.name}
                </option>
              ))}
            </select>
          </div>

          {/* Essential Quick Sliders (Always Visible) */}
          <div className="p-3.5 bg-[#0B0C0E] rounded-xl border border-slate-800/80 space-y-3.5">
            {(
              [
                { key: 'exposure', label: 'Exposure', min: -40, max: 40, unit: ' EV' },
                { key: 'contrast', label: 'Contrast', min: -40, max: 50, unit: '%' },
                { key: 'saturation', label: 'Saturation', min: -100, max: 60, unit: '%' },
                { key: 'temperature', label: 'Warm / Cool Temp', min: -60, max: 60, unit: '' },
              ] as const
            ).map((slider) => {
              const val = colorGrade[slider.key];
              return (
                <div key={slider.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">{slider.label}</span>
                    <span className="font-mono tabular-nums text-slate-400">
                      {val > 0 && slider.min < 0 ? `+${val}` : val}
                      {slider.unit}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={slider.min}
                    max={slider.max}
                    value={val}
                    onChange={(e) =>
                      onUpdateColorGrade({ [slider.key]: Number(e.target.value) })
                    }
                    className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                  />
                </div>
              );
            })}
          </div>

          {/* Collapsible Pro 3-Way Color Wheels & Film Texture Sliders */}
          <div className="rounded-xl border border-slate-800/80 bg-[#0B0C0E] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowProColorTools((prev) => !prev)}
              className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-slate-300 hover:text-white transition-colors"
            >
              <span>Pro 3-Way Wheels & Film Optics</span>
              {showProColorTools ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {showProColorTools && (
              <div className="p-3.5 pt-2 border-t border-slate-800/70 space-y-4">
                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mb-2">
                    <span>Lift · Gamma · Gain Wheels</span>
                    <span className="font-mono text-[10px] text-slate-500">Tap wheel to shift</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    {(
                      [
                        { id: 'lift', label: 'Shadows', r: colorGrade.liftR, b: colorGrade.liftB },
                        { id: 'gamma', label: 'Midtones', r: colorGrade.gammaR, b: colorGrade.gammaB },
                        { id: 'gain', label: 'Highlights', r: colorGrade.gainR, b: colorGrade.gainB },
                      ] as const
                    ).map((wheel) => {
                      const puckX = Math.max(-28, Math.min(28, wheel.r * 0.75));
                      const puckY = Math.max(-28, Math.min(28, wheel.b * 0.75));
                      return (
                        <div key={wheel.id} className="flex flex-col items-center">
                          <div
                            onClick={(e) =>
                              updateWheelFromPoint(
                                wheel.id,
                                e.clientX,
                                e.clientY,
                                e.currentTarget.getBoundingClientRect()
                              )
                            }
                            onTouchStart={(e) => {
                              const touch = e.touches[0];
                              if (touch) {
                                updateWheelFromPoint(
                                  wheel.id,
                                  touch.clientX,
                                  touch.clientY,
                                  e.currentTarget.getBoundingClientRect()
                                );
                              }
                            }}
                            className="relative w-20 h-20 rounded-full cursor-crosshair border border-slate-700/90 shadow-inner flex items-center justify-center touch-none"
                            style={{
                              background:
                                'conic-gradient(from 0deg, rgba(239,68,68,0.35), rgba(245,158,11,0.35), rgba(16,185,129,0.35), rgba(6,182,212,0.35), rgba(99,102,241,0.35), rgba(236,72,153,0.35), rgba(239,68,68,0.35))',
                            }}
                          >
                            <div className="w-12 h-12 rounded-full bg-[#0B0C0E]/75 border border-slate-800/60 pointer-events-none" />
                            <div className="absolute inset-x-0 top-1/2 h-px bg-white/10 pointer-events-none" />
                            <div className="absolute inset-y-0 left-1/2 w-px bg-white/10 pointer-events-none" />
                            <div
                              style={{
                                transform: `translate(${puckX}px, ${puckY}px)`,
                              }}
                              className="absolute w-3.5 h-3.5 rounded-full bg-white border-2 border-slate-950 shadow pointer-events-none"
                            />
                          </div>
                          <span className="text-[11px] font-medium text-slate-300 mt-1.5">
                            {wheel.label}
                          </span>
                          <span className="font-mono text-[10px] tabular-nums text-slate-500">
                            {wheel.r >= 0 ? `+${wheel.r}` : wheel.r} / {wheel.b >= 0 ? `+${wheel.b}` : wheel.b}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Film Emulation Sliders */}
                <div className="space-y-3 pt-2 border-t border-slate-800/70">
                  {(
                    [
                      { key: 'tint', label: 'Green / Magenta Tint', min: -50, max: 50, unit: '' },
                      { key: 'filmGrain', label: '35mm Film Grain', min: 0, max: 80, unit: '%' },
                      { key: 'halation', label: 'Anamorphic Halation', min: 0, max: 80, unit: '%' },
                      { key: 'vignette', label: 'Lens Vignette', min: 0, max: 60, unit: '%' },
                    ] as const
                  ).map((slider) => {
                    const val = colorGrade[slider.key];
                    return (
                      <div key={slider.key} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-300">{slider.label}</span>
                          <span className="font-mono tabular-nums text-slate-400">
                            {val > 0 && slider.min < 0 ? `+${val}` : val}
                            {slider.unit}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={slider.min}
                          max={slider.max}
                          value={val}
                          onChange={(e) =>
                            onUpdateColorGrade({ [slider.key]: Number(e.target.value) })
                          }
                          className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Simplified Audio Mixer, AI Voiceover & AI Music Score */}
      {activeTab === 'audio' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold text-slate-200">Audio & AI Sound Studio</h3>
              <p className="text-[11px] text-slate-400">Voiceover, Music Score & Track Levels</p>
            </div>
            <input
              ref={audioFileInputRef}
              type="file"
              accept="audio/*"
              onChange={handleAudioFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => audioFileInputRef.current?.click()}
              className="min-h-[38px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-emerald-400" />
              <span>Upload Audio</span>
            </button>
          </div>

          {/* AI Studio Voiceover & Narration Synthesis (gemini-3.8-flash-lite-tts) */}
          <div className="p-3.5 bg-[#0B0C0E] rounded-xl border border-slate-800/90 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-xs font-semibold text-slate-200">AI Voiceover (Track A1)</span>
              </div>
              {project.extractedScript?.fullScript && (
                <button
                  type="button"
                  onClick={() => setVoScript(project.extractedScript!.fullScript.slice(0, 450))}
                  className="text-[11px] font-medium text-amber-400 hover:text-amber-300 underline"
                >
                  Use Extracted Script
                </button>
              )}
            </div>

            <div>
              <select
                value={voVoice}
                onChange={(e) => setVoVoice(e.target.value as typeof voVoice)}
                className="w-full min-h-[40px] bg-[#121418] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="Kore">Kore — Warm Editorial Narrator</option>
                <option value="Charon">Charon — Deep Cinema Trailer</option>
                <option value="Puck">Puck — Dynamic Commercial Host</option>
                <option value="Fenrir">Fenrir — Authoritative Documentary</option>
                <option value="Zephyr">Zephyr — Crisp Modern Minimalist</option>
              </select>
            </div>

            <textarea
              rows={2}
              value={voScript}
              onChange={(e) => setVoScript(e.target.value)}
              placeholder="Enter narration script to generate a 24kHz WAV voiceover on Track A1..."
              className="w-full bg-[#121418] border border-slate-800 rounded-lg p-2.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500 resize-none"
            />

            {voError && <p className="text-[11px] text-rose-400">{voError}</p>}

            <button
              type="button"
              disabled={isGeneratingVo || !voScript.trim()}
              onClick={handleSynthesizeVoiceover}
              className="w-full min-h-[42px] py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              {isGeneratingVo ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Synthesizing Voiceover...</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>Generate Voiceover to A1</span>
                </>
              )}
            </button>

            {lastVoClip && (
              <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-amber-300 font-medium truncate">
                    Added: {lastVoClip.title}
                  </span>
                  <a
                    href={lastVoClip.url}
                    download="voiceover.wav"
                    className="text-cyan-400 hover:text-cyan-300 underline shrink-0"
                  >
                    Download WAV
                  </a>
                </div>
                <audio controls src={lastVoClip.url} className="w-full h-8" />
              </div>
            )}
          </div>

          {/* AI Original Film Score & Beat Synthesis */}
          <div className="p-3.5 bg-[#0B0C0E] rounded-xl border border-slate-800/90 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Music className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-xs font-semibold text-slate-200">AI Music Score (Track A2)</span>
              </div>
              <span className="font-mono text-[10px] text-slate-400">44.1kHz Stereo WAV</span>
            </div>

            <textarea
              rows={2}
              value={musicPrompt}
              onChange={(e) => setMusicPrompt(e.target.value)}
              placeholder="Describe beat & mood, e.g., cool catchy music with beat and a forensic style sound..."
              className="w-full bg-[#121418] border border-slate-800 rounded-lg p-2.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500 resize-none"
            />

            {musicError && <p className="text-[11px] text-rose-400">{musicError}</p>}

            <button
              type="button"
              disabled={isGeneratingMusic || !musicPrompt.trim()}
              onClick={handleSynthesizeMusicScore}
              className="w-full min-h-[42px] py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              {isGeneratingMusic ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Composing Score...</span>
                </>
              ) : (
                <>
                  <Music className="w-3.5 h-3.5" />
                  <span>Generate Score to A2</span>
                </>
              )}
            </button>

            {lastMusicClip && (
              <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-emerald-400 font-medium truncate">
                    Added: {lastMusicClip.title}
                  </span>
                  <a
                    href={lastMusicClip.url}
                    download="ai-music-score.wav"
                    className="text-cyan-400 hover:text-cyan-300 underline shrink-0"
                  >
                    Download WAV
                  </a>
                </div>
                <audio controls src={lastMusicClip.url} className="w-full h-8" />
              </div>
            )}
          </div>

          {/* 4-Channel Mixer Levels */}
          <div className="grid grid-cols-4 gap-2 bg-[#0B0C0E] p-3 rounded-xl border border-slate-800/90">
            {project.audioChannels.map((ch) => {
              const meterHeight = getChannelMeterHeight(ch);
              return (
                <div
                  key={ch.id}
                  className="flex flex-col items-center bg-[#121418] p-2 rounded-lg border border-slate-800/70"
                >
                  <span className="text-[10px] font-semibold text-slate-300 truncate max-w-full">
                    {ch.id}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-amber-400 mt-0.5">
                    {ch.volumeDb > 0 ? `+${ch.volumeDb.toFixed(1)}` : ch.volumeDb.toFixed(1)}dB
                  </span>

                  <div className="flex items-center gap-2 my-2 h-24">
                    <input
                      type="range"
                      min={-48}
                      max={6}
                      step={0.5}
                      value={ch.volumeDb}
                      onChange={(e) =>
                        onUpdateAudioChannel(ch.id, { volumeDb: Number(e.target.value) })
                      }
                      style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                      className="h-full w-3 bg-slate-800 rounded cursor-pointer accent-amber-500"
                    />
                    <div className="w-2 h-full bg-[#08090B] rounded-full overflow-hidden flex flex-col justify-end p-[1px]">
                      <div
                        style={{ height: `${meterHeight}%` }}
                        className={`w-full rounded-full transition-all duration-100 ${
                          meterHeight > 88
                            ? 'bg-rose-500'
                            : meterHeight > 70
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                        }`}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1 w-full">
                    <button
                      type="button"
                      onClick={() => onUpdateAudioChannel(ch.id, { muted: !ch.muted })}
                      className={`flex-1 min-h-[32px] rounded text-[10px] font-mono font-semibold transition-colors ${
                        ch.muted
                          ? 'bg-rose-500/25 text-rose-300 border border-rose-500/40'
                          : 'bg-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateAudioChannel(ch.id, { solo: !ch.solo })}
                      className={`flex-1 min-h-[32px] rounded text-[10px] font-mono font-semibold transition-colors ${
                        ch.solo
                          ? 'bg-amber-500/25 text-amber-300 border border-amber-500/40'
                          : 'bg-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      S
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Collapsible 3-Band Master EQ */}
          <div className="rounded-xl border border-slate-800/80 bg-[#0B0C0E] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvancedEq((prev) => !prev)}
              className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-slate-300 hover:text-white transition-colors"
            >
              <span>Master Bus 3-Band EQ</span>
              {showAdvancedEq ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {showAdvancedEq && (
              <div className="p-3.5 pt-2 border-t border-slate-800/70 space-y-2.5">
                {(
                  [
                    { key: 'eqLow', label: 'Low Shelf · 100 Hz' },
                    { key: 'eqMid', label: 'Presence Peak · 1.8 kHz' },
                    { key: 'eqHigh', label: 'Air Brilliance · 10 kHz' },
                  ] as const
                ).map((band) => {
                  const masterCh =
                    project.audioChannels.find((c) => c.id === 'MASTER') || project.audioChannels[0];
                  const val = masterCh[band.key];
                  return (
                    <div key={band.key} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-400">{band.label}</span>
                        <span className="font-mono tabular-nums text-slate-300">
                          {val >= 0 ? `+${val.toFixed(1)}` : val.toFixed(1)} dB
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-12}
                        max={12}
                        step={0.5}
                        value={val}
                        onChange={(e) =>
                          onUpdateAudioChannel(masterCh.id, { [band.key]: Number(e.target.value) })
                        }
                        className="w-full h-2 bg-slate-800 rounded cursor-pointer accent-amber-500"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Selected Timeline Clip & AI Animation Parameters */}
      {activeTab === 'clip' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {selectedClip ? (
            <>
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-mono text-[10px] text-amber-400 uppercase">
                    Track {selectedClip.trackId} · {selectedClip.type}
                  </span>
                  <h3 className="text-xs font-semibold text-slate-100 mt-0.5">
                    {selectedClip.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteClip(selectedClip.id)}
                  title="Remove Clip from Timeline"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Clip Label</label>
                <input
                  type="text"
                  value={selectedClip.title}
                  onChange={(e) => onUpdateClip(selectedClip.id, { title: e.target.value })}
                  className="w-full min-h-[40px] bg-[#0B0C0E] border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="space-y-2.5 p-3 bg-[#0B0C0E] rounded-xl border border-slate-800/90">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Start (sec)</label>
                    <input
                      type="number"
                      min={0}
                      max={Math.max(0, project.durationSeconds - 0.5)}
                      step={0.5}
                      value={selectedClip.startTime}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, {
                          startTime: Math.max(0, Number(e.target.value)),
                        })
                      }
                      className="w-full min-h-[38px] bg-[#121418] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Duration (sec)</label>
                    <input
                      type="number"
                      min={0.5}
                      max={600}
                      step={0.5}
                      value={selectedClip.duration}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, {
                          duration: Math.max(0.5, Number(e.target.value)),
                        })
                      }
                      className="w-full min-h-[38px] bg-[#121418] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-200"
                    />
                  </div>
                </div>

                {/* Quick Expand / Restore Cut Length Controls */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(selectedClip.id, {
                        duration: Math.max(0.5, Number((selectedClip.duration - 1).toFixed(2))),
                      })
                    }
                    className="flex-1 min-h-[34px] px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-300"
                  >
                    -1s Trim
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(selectedClip.id, {
                        duration: Number((selectedClip.duration + 1).toFixed(2)),
                      })
                    }
                    className="flex-1 min-h-[34px] px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[11px] font-mono font-semibold text-emerald-300"
                  >
                    +1s Expand
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(selectedClip.id, {
                        duration: Number((selectedClip.duration + 3).toFixed(2)),
                      })
                    }
                    className="flex-1 min-h-[34px] px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[11px] font-mono font-semibold text-emerald-300"
                  >
                    +3s Expand
                  </button>
                  {selectedClip.sourceDuration &&
                    selectedClip.sourceDuration > selectedClip.duration && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateClip(selectedClip.id, {
                            duration: selectedClip.sourceDuration,
                            mediaOffset: 0,
                          })
                        }
                        className="w-full min-h-[34px] mt-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-[11px] font-semibold text-amber-300"
                      >
                        Restore Original Uncut Length ({selectedClip.sourceDuration}s)
                      </button>
                    )}
                </div>
              </div>

              {/* Slow & Fast Speed Control Card (Works for Video, Image & Music/Audio Clips) */}
              <div className="p-3.5 bg-[#0B0C0E] rounded-xl border border-slate-800/90 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">
                    Playback Speed (Slow / Fast)
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-cyan-400">
                    {(selectedClip.motionSpeed || 1).toFixed(2)}x
                  </span>
                </div>

                <div className="grid grid-cols-6 gap-1">
                  {[0.25, 0.5, 1, 1.5, 2, 4].map((spd) => {
                    const isCurrent = Math.abs((selectedClip.motionSpeed || 1) - spd) < 0.04;
                    return (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => onUpdateClip(selectedClip.id, { motionSpeed: spd })}
                        className={`min-h-[34px] rounded-md font-mono text-[11px] font-semibold transition-colors ${
                          isCurrent
                            ? 'bg-cyan-500 text-slate-950'
                            : 'bg-[#121418] text-slate-300 hover:bg-slate-800 border border-slate-800'
                        }`}
                      >
                        {spd}x
                      </button>
                    );
                  })}
                </div>

                <input
                  type="range"
                  min={0.25}
                  max={4.0}
                  step={0.05}
                  value={selectedClip.motionSpeed || 1}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, { motionSpeed: Number(e.target.value) })
                  }
                  className="w-full h-2 bg-slate-800 rounded cursor-pointer accent-cyan-400"
                />
              </div>

              {/* Clip Audio Mute & Sound Detach Controls */}
              {(Boolean(selectedClip.videoUrl) ||
                Boolean(selectedClip.audioUrl) ||
                selectedClip.trackId === 'A1' ||
                selectedClip.trackId === 'A2') && (
                <div className="p-3.5 bg-[#0B0C0E] rounded-xl border border-slate-800/90 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-200">
                      Clip Audio & Sound Control
                    </span>
                    {selectedClip.audioDetached && (
                      <span className="font-mono text-[10px] text-cyan-400">
                        Audio Detached
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onToggleMuteClip(selectedClip.id)}
                    className={`w-full min-h-[42px] py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      selectedClip.muted || selectedClip.audioDetached
                        ? 'bg-rose-500/20 border-rose-500/50 text-rose-200 hover:bg-rose-500/30'
                        : 'bg-slate-800/90 border-slate-700 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    {selectedClip.muted || selectedClip.audioDetached ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                        <span>Clip Audio Muted (Tap to Unmute)</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Mute Clip Audio</span>
                      </>
                    )}
                  </button>

                  {selectedClip.videoUrl && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onDetachAudioFromClip(selectedClip.id, 'A1')}
                        className="min-h-[40px] py-1.5 px-2.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-200 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Unlink className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span>Detach to A1</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDetachAudioFromClip(selectedClip.id, 'A2')}
                        className="min-h-[40px] py-1.5 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-200 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Unlink className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>Detach to A2</span>
                      </button>
                    </div>
                  )}

                  {selectedClip.audioUrl && (
                    <div className="pt-2 border-t border-slate-800/80 space-y-2">
                      <audio controls src={selectedClip.audioUrl} className="w-full h-8" />
                      <a
                        href={selectedClip.audioUrl}
                        download={`${selectedClip.title
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '_')}.wav`}
                        className="w-full min-h-[38px] py-1.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-cyan-300 flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download Clip Audio (.WAV)</span>
                      </a>
                    </div>
                  )}
                </div>
              )}

              {(selectedClip.trackId === 'V1' ||
                selectedClip.type === 'image-motion' ||
                selectedClip.type === 'video') && (
                <>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1.5">
                      Camera Motion Trajectory
                    </label>
                    <select
                      value={selectedClip.cameraMotion}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, {
                          cameraMotion: e.target.value as CameraMotionType,
                        })
                      }
                      className="w-full min-h-[42px] bg-[#0B0C0E] border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                    >
                      {CAMERA_MOTION_OPTIONS.map((cam) => (
                        <option key={cam.id} value={cam.id}>
                          {cam.label} ({cam.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Style Parameter
                    </label>
                    <select
                      value={selectedClip.stylePreset}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, {
                          stylePreset: e.target.value as AnimationStylePreset,
                        })
                      }
                      className="w-full min-h-[42px] bg-[#0B0C0E] border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                    >
                      {STYLE_PRESETS.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="pt-2 border-t border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => onExtendClipWithAI(selectedClip)}
                      className="w-full min-h-[44px] py-2 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Extend / Animate Clip with AI</span>
                    </button>
                  </div>
                </>
              )}

              {selectedClip.trackId === 'V2' && (
                <div className="space-y-3 pt-2 border-t border-slate-800/80">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Caption / Headline Text
                    </label>
                    <input
                      type="text"
                      value={selectedClip.overlayText || ''}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, { overlayText: e.target.value })
                      }
                      className="w-full min-h-[40px] bg-[#0B0C0E] border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Subtext / Speaker Label
                    </label>
                    <input
                      type="text"
                      value={selectedClip.overlaySubtext || ''}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, { overlaySubtext: e.target.value })
                      }
                      className="w-full min-h-[40px] bg-[#0B0C0E] border border-slate-800 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-200"
                    />
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="h-48 flex flex-col items-center justify-center text-center p-4 border border-dashed border-slate-800 rounded-xl text-slate-500">
              <Camera className="w-6 h-6 mb-2 text-slate-600" />
              <p className="text-xs font-medium text-slate-300">No Clip Selected</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Tap any clip block in the timeline to adjust its timing, captions, or camera motion.
              </p>
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
