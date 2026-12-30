import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, Modality, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '50mb' }));

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please check Settings > Secrets in AI Studio.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// 1. AI Cinematography Prompt Director & Storyboard Breakdown (gemini-3.8-flash)
app.post('/api/prompt/enhance', async (req, res) => {
  try {
    const { prompt, stylePreset, cameraMotion, aspectRatio } = req.body;
    if (!prompt || typeof prompt !== 'string') {
      res.status(400).json({ error: 'Prompt text is required.' });
      return;
    }

    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: `Enhance this video generation prompt for a professional cinema studio.
Original description: "${prompt}"
Target style preset: "${stylePreset || '35mm Anamorphic Film'}"
Camera motion: "${cameraMotion || 'dolly-in'}"
Aspect ratio: "${aspectRatio || '16:9'}"`,
      config: {
        systemInstruction:
          'You are an award-winning Director of Photography and AI Video Prompt Engineer. Transform user descriptions into vivid, camera-ready production prompts with specific lighting, lens focal length, texture, motion dynamics, and a 3-shot sequence breakdown. Keep responses concise and production-focused.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            enhancedPrompt: {
              type: Type.STRING,
              description: 'Detailed cinematic prompt ready for video synthesis.',
            },
            negativePrompt: {
              type: Type.STRING,
              description: 'Artifacts and unwanted visual elements to exclude.',
            },
            lensAndLighting: {
              type: Type.STRING,
              description: 'Recommended focal length, aperture, and lighting setup.',
            },
            recommendedLut: {
              type: Type.STRING,
              description: 'Recommended color grading LUT preset name.',
            },
            shots: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  shotNumber: { type: Type.INTEGER },
                  title: { type: Type.STRING },
                  durationSec: { type: Type.INTEGER },
                  cameraAction: { type: Type.STRING },
                  visualPrompt: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to enhance prompt.';
    console.error('Error in /api/prompt/enhance:', message);
    res.status(500).json({ error: message });
  }
});

// 2. AI Video Generation, Image-to-Video Animation & Video Extension (gemini-omni-1.2-flash)
app.post('/api/video/generate', async (req, res) => {
  try {
    const {
      prompt,
      stylePreset,
      cameraMotion,
      aspectRatio = '16:9',
      resolution = '720p',
      duration = '5s',
      keyframeBase64,
      keyframeMimeType = 'image/jpeg',
      previousInteractionId,
    } = req.body;

    if (!prompt || typeof prompt !== 'string') {
      res.status(400).json({ error: 'Prompt is required for video generation.' });
      return;
    }

    const ai = getGeminiClient();

    const validAspectRatio = aspectRatio === '9:16' || aspectRatio === '4:5' ? '9:16' : '16:9';
    const validResolution = ['360p', '720p', '1080p', '4k'].includes(resolution) ? resolution : '720p';
    const validDuration = /^\d+s$/.test(duration) ? duration : '5s';

    const fullDirectorPrompt = `${prompt}. Visual style: ${stylePreset || '35mm Anamorphic Film'}. Camera movement: ${cameraMotion || 'smooth dolly-in'}. High dynamic range cinematography.`;

    const hasInlineKeyframe =
      typeof keyframeBase64 === 'string' && keyframeBase64.startsWith('data:image/');

    const inputPayload = hasInlineKeyframe
      ? [
          {
            type: 'image' as const,
            mime_type: keyframeMimeType,
            data: keyframeBase64.replace(/^data:[^;]+;base64,/, ''),
          },
          {
            type: 'text' as const,
            text: fullDirectorPrompt,
          },
        ]
      : fullDirectorPrompt;

    // Use supported model name, with graceful fallback if region/API version uses 1.1 or 1.2
    let interaction;
    try {
      interaction = await ai.interactions.create(
        {
          model: 'gemini-omni-1.1-flash',
          ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
          input: inputPayload,
          background: false,
          store: true,
          stream: false,
          response_format: {
            type: 'video',
            aspect_ratio: validAspectRatio,
            duration: validDuration,
            resolution: validResolution,
          },
        },
        { timeout: 300000 }
      );
    } catch (modelErr: unknown) {
      const errStr = modelErr instanceof Error ? modelErr.message : String(modelErr);
      if (errStr.includes('404') || errStr.includes('not found')) {
        interaction = await ai.interactions.create(
          {
            model: 'gemini-omni-1.2-flash',
            ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
            input: inputPayload,
            background: false,
            store: true,
            stream: false,
            response_format: {
              type: 'video',
              aspect_ratio: validAspectRatio,
              duration: validDuration,
              resolution: validResolution,
            },
          },
          { timeout: 300000 }
        );
      } else {
        throw modelErr;
      }
    }

    const videoPart = interaction.output_video;
    if (videoPart && videoPart.data) {
      const mimeType = videoPart.mime_type || 'video/mp4';
      res.json({
        interactionId: interaction.id,
        videoUrl: `data:${mimeType};base64,${videoPart.data}`,
        mimeType,
      });
      return;
    }

    if (videoPart && videoPart.uri) {
      res.json({
        interactionId: interaction.id,
        videoUrl: videoPart.uri,
        mimeType: videoPart.mime_type || 'video/mp4',
      });
      return;
    }

    res.status(502).json({
      error: 'Model completed interaction without returning video bytes. Try generating a Keyframe or adjusting prompt parameters.',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Video generation failed.';
    console.error('Error in /api/video/generate:', message);
    res.status(500).json({ error: message });
  }
});

// 3. AI Keyframe / Storyboard Frame Synthesis (gemini-3.1-flash-lite-image)
app.post('/api/storyboard/frame', async (req, res) => {
  try {
    const { prompt, stylePreset, aspectRatio = '16:9' } = req.body;
    if (!prompt || typeof prompt !== 'string') {
      res.status(400).json({ error: 'Prompt is required for keyframe generation.' });
      return;
    }

    const ai = getGeminiClient();
    const mappedAspect =
      aspectRatio === '9:16'
        ? '9:16'
        : aspectRatio === '1:1'
        ? '1:1'
        : aspectRatio === '4:5'
        ? '3:4'
        : '16:9';

    const fullPrompt = `${prompt}. Style: ${stylePreset || '35mm Anamorphic Film'}. Cinematic still frame, high contrast editorial lighting, shallow depth of field.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-3.1-flash-lite-image',
      input: fullPrompt,
      response_modalities: ['image', 'text'],
      generation_config: {
        image_config: {
          aspect_ratio: mappedAspect,
        },
      },
    });

    const imageOut = interaction.output_image;
    if (imageOut && imageOut.data) {
      const mimeType = imageOut.mime_type || 'image/png';
      res.json({
        interactionId: interaction.id,
        imageUrl: `data:${mimeType};base64,${imageOut.data}`,
      });
      return;
    }

    for (const step of interaction.steps || []) {
      if (step.type === 'model_output' && Array.isArray(step.content)) {
        for (const item of step.content) {
          if (item.type === 'image' && 'data' in item && item.data) {
            const mimeType = 'mime_type' in item && item.mime_type ? item.mime_type : 'image/png';
            res.json({
              interactionId: interaction.id,
              imageUrl: `data:${mimeType};base64,${item.data}`,
            });
            return;
          }
        }
      }
    }

    res.status(502).json({ error: 'No image data returned from keyframe synthesis.' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Keyframe synthesis failed.';
    console.error('Error in /api/storyboard/frame:', message);
    res.status(500).json({ error: message });
  }
});

// Helper to wrap raw 16-bit PCM bytes in a standard RIFF WAVE header
function wrapPcm16InWavHeader(
  pcmBuffer: Buffer,
  sampleRate = 24000,
  numChannels = 1
): Buffer {
  // If buffer already starts with "RIFF", return as-is
  if (
    pcmBuffer.length >= 4 &&
    pcmBuffer.toString('ascii', 0, 4) === 'RIFF'
  ) {
    return pcmBuffer;
  }
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // Subchunk1Size (16 for PCM)
  header.writeUInt16LE(1, 20); // AudioFormat (1 = PCM)
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

interface AiMusicComposition {
  tempoBpm: number;
  durationSeconds: number;
  kickPattern: number[]; // 16 steps (0..1)
  snarePattern: number[]; // 16 steps (0..1)
  hatPattern: number[]; // 16 steps (0..1)
  bassMidiNotes: number[]; // 16 steps (MIDI note or 0 for rest)
  leadMidiNotes: number[]; // 16 steps (MIDI note or 0 for rest)
  padChordMidi: number[]; // 3-4 MIDI notes
  delayMix: number; // 0.1 to 0.6
  driveAmount: number; // 1.0 to 2.5
}

function midiToFreq(midi: number): number {
  if (!midi || midi <= 0) return 0;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Renders a Gemini-composed multi-track musical arrangement (drums, sub-bass,
 * forensic/arp pluck lead with stereo ping-pong delay, and detuned harmonic pad)
 * into a 44.1kHz 16-bit Stereo WAV base64 string.
 */
function renderAiMusicCompositionToWavBase64(comp: AiMusicComposition): string {
  const sampleRate = 44100;
  const numChannels = 2;
  const bpm = Math.max(65, Math.min(165, comp.tempoBpm || 110));
  const durationSec = Math.max(8, Math.min(20, comp.durationSeconds || 12));
  const totalSamples = Math.floor(sampleRate * durationSec);

  const leftBuf = new Float32Array(totalSamples);
  const rightBuf = new Float32Array(totalSamples);

  const stepDurationSec = 60 / bpm / 4; // 16th note duration
  const kickSteps = comp.kickPattern?.length === 16 ? comp.kickPattern : [1, 0, 0, 0, 0, 0, 0.8, 0, 1, 0, 0, 0, 0, 0, 0.6, 0];
  const snareSteps = comp.snarePattern?.length === 16 ? comp.snarePattern : [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0.3];
  const hatSteps = comp.hatPattern?.length === 16 ? comp.hatPattern : [0.7, 0.3, 0.8, 0.3, 0.7, 0.3, 0.8, 0.4, 0.7, 0.3, 0.8, 0.3, 0.7, 0.4, 0.9, 0.5];
  const bassNotes = comp.bassMidiNotes?.length === 16 ? comp.bassMidiNotes : [38, 38, 0, 38, 41, 0, 45, 43, 38, 38, 0, 38, 46, 45, 41, 38];
  const leadNotes = comp.leadMidiNotes?.length === 16 ? comp.leadMidiNotes : [62, 0, 69, 65, 62, 74, 0, 69, 65, 0, 72, 69, 65, 62, 69, 74];
  const padChord = comp.padChordMidi?.length ? comp.padChordMidi.slice(0, 4) : [50, 53, 57, 64];
  const drive = Math.max(1.0, Math.min(2.2, comp.driveAmount || 1.35));

  const padFreqs = padChord.map(midiToFreq).filter((f) => f > 20);

  // Deterministic pseudo-random noise generator for crisp percussion
  let rngState = 1337;
  const nextNoise = () => {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return (rngState / 2147483648) - 1.0;
  };

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const stepIndex = Math.floor(t / stepDurationSec) % 16;
    const stepLocalTime = t - Math.floor(t / stepDurationSec) * stepDurationSec;
    const stepProgress = stepLocalTime / stepDurationSec;

    let sampleL = 0;
    let sampleR = 0;

    // 1. Kick Drum (sub pitch drop 135Hz -> 42Hz + transient click)
    const kickVel = kickSteps[stepIndex] || 0;
    if (kickVel > 0 && stepLocalTime < 0.28) {
      const kickEnv = Math.exp(-stepLocalTime * 15) * kickVel;
      const instFreq = 42 + 95 * Math.exp(-stepLocalTime * 38);
      const kickWave = Math.sin(2 * Math.PI * instFreq * stepLocalTime);
      const click = stepLocalTime < 0.012 ? Math.sin(2 * Math.PI * 1100 * stepLocalTime) * 0.35 : 0;
      const kSignal = (kickWave + click) * kickEnv * 0.52;
      sampleL += kSignal;
      sampleR += kSignal;
    }

    // 2. Snare / Rimshot (body + crisp filtered noise)
    const snareVel = snareSteps[stepIndex] || 0;
    if (snareVel > 0 && stepLocalTime < 0.22) {
      const bodyEnv = Math.exp(-stepLocalTime * 28) * snareVel;
      const noiseEnv = Math.exp(-stepLocalTime * 19) * snareVel;
      const body = Math.sin(2 * Math.PI * 185 * stepLocalTime) * bodyEnv * 0.25;
      const noise = nextNoise() * noiseEnv * 0.32;
      sampleL += body + noise * 1.05;
      sampleR += body + noise * 0.95;
    }

    // 3. Hi-Hat (metallic high-frequency shimmer)
    const hatVel = hatSteps[stepIndex] || 0;
    if (hatVel > 0 && stepLocalTime < 0.08) {
      const hatEnv = Math.exp(-stepLocalTime * 55) * hatVel;
      const metallic =
        (Math.sin(2 * Math.PI * 6420 * stepLocalTime) * 0.4 + nextNoise() * 0.6) *
        hatEnv *
        0.18;
      sampleL += metallic * 0.85;
      sampleR += metallic * 1.15;
    }

    // 4. Resonant Bassline
    const bassMidi = bassNotes[stepIndex] || 0;
    if (bassMidi > 0) {
      const bf = midiToFreq(bassMidi);
      const bassEnv = Math.exp(-stepProgress * 3.2) * (1 - Math.exp(-stepLocalTime * 180));
      const sub = Math.sin(2 * Math.PI * bf * t);
      const harmonic = Math.sin(2 * Math.PI * bf * 2 * t) * Math.exp(-stepProgress * 6) * 0.45;
      const bassSig = Math.tanh((sub + harmonic) * drive) * bassEnv * 0.34;
      sampleL += bassSig;
      sampleR += bassSig;
    }

    // 5. Forensic / Pluck Arpeggio Lead (FM bell + crystalline harmonics)
    const leadMidi = leadNotes[stepIndex] || 0;
    if (leadMidi > 0) {
      const lf = midiToFreq(leadMidi);
      const leadEnv = Math.exp(-stepProgress * 4.5) * (1 - Math.exp(-stepLocalTime * 240));
      const modIndex = 1.8 * Math.exp(-stepProgress * 8);
      const modulator = Math.sin(2 * Math.PI * lf * 2.0 * t) * modIndex;
      const carrier = Math.sin(2 * Math.PI * lf * t + modulator);
      const pan = Math.sin(stepIndex * 0.9) * 0.35;
      const leadSig = carrier * leadEnv * 0.22;
      sampleL += leadSig * (1 - pan);
      sampleR += leadSig * (1 + pan);
    }

    // 6. Lush Stereo Detuned Pad Chords with slow LFO movement
    const lfo = 0.72 + 0.28 * Math.sin(2 * Math.PI * 0.22 * t);
    let padL = 0;
    let padR = 0;
    for (let p = 0; p < padFreqs.length; p++) {
      const pf = padFreqs[p];
      padL += Math.sin(2 * Math.PI * (pf * 0.998) * t + p) * 0.055;
      padR += Math.sin(2 * Math.PI * (pf * 1.002) * t + p * 1.3) * 0.055;
    }
    sampleL += padL * lfo;
    sampleR += padR * lfo;

    leftBuf[i] = sampleL;
    rightBuf[i] = sampleR;
  }

  // Apply Stereo Ping-Pong Delay (3/16th note echo for catchy forensic/cinematic depth)
  const delaySamples = Math.max(1, Math.floor(stepDurationSec * 3 * sampleRate));
  const delayMix = Math.max(0.15, Math.min(0.45, comp.delayMix || 0.28));
  for (let i = delaySamples; i < totalSamples; i++) {
    leftBuf[i] += rightBuf[i - delaySamples] * delayMix;
    rightBuf[i] += leftBuf[i - delaySamples] * delayMix;
  }

  // Master Soft-Clip Limiter + Fade-in / Fade-out & Encode to 16-bit Stereo PCM
  const pcmBuffer = Buffer.alloc(totalSamples * numChannels * 2);
  const fadeSamples = Math.floor(sampleRate * 0.15);

  for (let i = 0; i < totalSamples; i++) {
    let fade = 1.0;
    if (i < fadeSamples) fade = i / fadeSamples;
    else if (i > totalSamples - fadeSamples) fade = (totalSamples - i) / fadeSamples;

    const outL = Math.tanh(leftBuf[i] * fade * 1.15);
    const outR = Math.tanh(rightBuf[i] * fade * 1.15);

    const intL = Math.max(-32767, Math.min(32767, Math.round(outL * 31500)));
    const intR = Math.max(-32767, Math.min(32767, Math.round(outR * 31500)));

    const byteOffset = i * 4;
    pcmBuffer.writeInt16LE(intL, byteOffset);
    pcmBuffer.writeInt16LE(intR, byteOffset + 2);
  }

  const wavBuffer = wrapPcm16InWavHeader(pcmBuffer, sampleRate, numChannels);
  return wavBuffer.toString('base64');
}

// 4. AI Studio Voiceover & Narration Synthesis
app.post('/api/audio/voiceover', async (req, res) => {
  try {
    const { text, voice = 'Kore', style = 'Clear, cinematic narrator' } = req.body;
    if (!text || typeof text !== 'string') {
      res.status(400).json({ error: 'Voiceover script text is required.' });
      return;
    }

    const ai = getGeminiClient();

    // Primary path: gemini-2.5-flash-preview-tts via generateContent
    try {
      const ttsResp = await ai.models.generateContent({
        model: 'gemini-2.5-flash-preview-tts',
        contents: [{ parts: [{ text: `${style}: ${text}` }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: voice },
            },
          },
        },
      });

      const inlineAudio = ttsResp.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (inlineAudio?.data) {
        const rawBuf = Buffer.from(inlineAudio.data, 'base64');
        const wavBuf = wrapPcm16InWavHeader(rawBuf, 24000, 1);
        res.json({
          audioUrl: `data:audio/wav;base64,${wavBuf.toString('base64')}`,
          mimeType: 'audio/wav',
        });
        return;
      }
    } catch {
      // Fallback to interactions API below
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text,
          annotations: [
            {
              type: 'speech_metadata',
              style,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'en-US',
            voice,
          },
        ],
      },
    });

    const audio = interaction.output_audio;
    if (audio && audio.data) {
      const rawBuf = Buffer.from(audio.data, 'base64');
      const wavBuf = wrapPcm16InWavHeader(rawBuf, 24000, 1);
      res.json({
        audioUrl: `data:audio/wav;base64,${wavBuf.toString('base64')}`,
        mimeType: 'audio/wav',
      });
      return;
    }

    res.status(502).json({ error: 'Voiceover generation returned no audio data.' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Voiceover synthesis failed.';
    console.error('Error in /api/audio/voiceover:', message);
    res.status(500).json({ error: 'Voiceover synthesis failed. Please try a shorter script.' });
  }
});

// 5. AI Original Film Score & Beat Generation
app.post('/api/audio/music', async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt || typeof prompt !== 'string') {
      res.status(400).json({ error: 'Music prompt is required.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured.' });
      return;
    }

    // Tier 1: Try Lyria 3 with v1alpha if available on the user's project
    try {
      const aiAlpha = new GoogleGenAI({
        apiKey,
        httpOptions: {
          apiVersion: 'v1alpha',
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });
      const response = await aiAlpha.models.generateContentStream({
        model: 'lyria-3-clip-preview',
        contents: prompt,
        config: {
          responseModalities: [Modality.AUDIO],
        },
      });

      let audioBase64 = '';
      for await (const chunk of response) {
        const parts = chunk.candidates?.[0]?.content?.parts;
        if (!parts) continue;
        for (const part of parts) {
          if (part.inlineData?.data) {
            audioBase64 += part.inlineData.data;
          }
        }
      }

      if (audioBase64) {
        const rawBuf = Buffer.from(audioBase64, 'base64');
        const wavBuf = wrapPcm16InWavHeader(rawBuf, 44100, 2);
        res.json({
          audioUrl: `data:audio/wav;base64,${wavBuf.toString('base64')}`,
          mimeType: 'audio/wav',
        });
        return;
      }
    } catch {
      // Proceed to Tier 2: Gemini AI Score Architect + Studio Stereo WAV DSP Synthesizer
    }

    // Tier 2: Compose custom multi-track arrangement via Gemini and synthesize 44.1kHz Stereo WAV
    const ai = getGeminiClient();
    let composition: AiMusicComposition = {
      tempoBpm: 112,
      durationSeconds: 12,
      kickPattern: [1, 0, 0, 0, 0, 0, 0.85, 0, 1, 0, 0, 0.4, 0, 0, 0.7, 0],
      snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0.35],
      hatPattern: [0.8, 0.35, 0.9, 0.35, 0.8, 0.35, 0.9, 0.5, 0.8, 0.35, 0.9, 0.35, 0.8, 0.5, 0.95, 0.6],
      bassMidiNotes: [38, 38, 0, 38, 41, 0, 45, 43, 38, 38, 0, 38, 46, 45, 41, 38],
      leadMidiNotes: [62, 65, 69, 0, 74, 72, 69, 65, 62, 0, 69, 72, 74, 69, 65, 62],
      padChordMidi: [50, 53, 57, 64],
      delayMix: 0.32,
      driveAmount: 1.4,
    };

    try {
      const scoreResponse = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: `Compose a 16-step multi-track electronic/cinematic musical score arrangement for this prompt: "${prompt}".
Design a catchy rhythm (kickPattern, snarePattern, hatPattern with 16 values from 0.0 to 1.0), a groovy 16-step bassline (bassMidiNotes using MIDI numbers 33..48, or 0 for rest), a 16-step lead motif/arpeggio (leadMidiNotes using MIDI numbers 57..79, or 0 for rest), and a 4-note harmonic pad chord (padChordMidi using MIDI numbers 48..67) that fits the exact mood of "${prompt}".`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              tempoBpm: { type: Type.NUMBER, description: 'Tempo in BPM between 70 and 150' },
              durationSeconds: { type: Type.NUMBER, description: 'Track length in seconds between 10 and 16' },
              kickPattern: { type: Type.ARRAY, items: { type: Type.NUMBER } },
              snarePattern: { type: Type.ARRAY, items: { type: Type.NUMBER } },
              hatPattern: { type: Type.ARRAY, items: { type: Type.NUMBER } },
              bassMidiNotes: { type: Type.ARRAY, items: { type: Type.INTEGER } },
              leadMidiNotes: { type: Type.ARRAY, items: { type: Type.INTEGER } },
              padChordMidi: { type: Type.ARRAY, items: { type: Type.INTEGER } },
              delayMix: { type: Type.NUMBER, description: 'Stereo echo mix between 0.15 and 0.45' },
              driveAmount: { type: Type.NUMBER, description: 'Warmth/drive between 1.0 and 2.0' },
            },
          },
        },
      });

      const parsed = JSON.parse((scoreResponse.text ?? '{}').trim());
      if (parsed && typeof parsed === 'object') {
        composition = { ...composition, ...parsed };
      }
    } catch {
      // Use default forensic/cinematic beat arrangement if JSON generation times out
    }

    const wavBase64 = renderAiMusicCompositionToWavBase64(composition);
    res.json({
      audioUrl: `data:audio/wav;base64,${wavBase64}`,
      mimeType: 'audio/wav',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Music score synthesis failed.';
    console.error('Error in /api/audio/music:', message);
    res.status(500).json({ error: 'Music score generation failed. Please try again.' });
  }
});

// 6. AI Video Link & Media File Caption / Script Extractor
app.post('/api/video/extract-script', async (req, res) => {
  try {
    const { videoUrl, mediaBase64, mimeType = 'video/mp4', titleHint = '' } = req.body;

    if (!videoUrl && !mediaBase64) {
      res.status(400).json({ error: 'Please provide a video URL or upload a video/audio file.' });
      return;
    }

    const ai = getGeminiClient();

    const scriptSchema = {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Title of the video or sequence.',
        },
        summary: {
          type: Type.STRING,
          description: 'Concise 1-2 sentence summary of the video content.',
        },
        fullScript: {
          type: Type.STRING,
          description: 'Complete verbatim transcript or script of the video in clean paragraphs.',
        },
        segments: {
          type: Type.ARRAY,
          description: 'Timestamped caption segments covering the video timeline.',
          items: {
            type: Type.OBJECT,
            properties: {
              startTime: {
                type: Type.NUMBER,
                description: 'Start time of the caption segment in seconds (e.g. 0, 3.5, 7.2).',
              },
              endTime: {
                type: Type.NUMBER,
                description: 'End time of the caption segment in seconds (e.g. 3.5, 7.2, 12.0).',
              },
              text: {
                type: Type.STRING,
                description: 'Spoken dialogue, narration, or caption text for this time range.',
              },
            },
          },
        },
      },
    };

    let inlineBase64Data: string | null =
      typeof mediaBase64 === 'string' && mediaBase64.length > 0
        ? mediaBase64.replace(/^data:[^;]+;base64,/, '')
        : null;
    let resolvedMimeType = mimeType;

    // If a URL was provided and no inline base64 yet, check if it's a direct downloadable media file (< 16MB)
    if (!inlineBase64Data && typeof videoUrl === 'string' && /^https?:\/\//i.test(videoUrl)) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 12000);
        const headOrGet = await fetch(videoUrl, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; KinoForgeStudio/1.0)',
          },
        });
        clearTimeout(timeoutId);

        const contentType = (headOrGet.headers.get('content-type') || '').toLowerCase();
        const contentLength = Number(headOrGet.headers.get('content-length') || '0');

        const isDirectMedia =
          contentType.startsWith('video/') ||
          contentType.startsWith('audio/') ||
          /\.(mp4|webm|mov|m4a|mp3|wav|ogg)(\?|$)/i.test(videoUrl);

        if (headOrGet.ok && isDirectMedia && contentLength < 16 * 1024 * 1024) {
          const arrayBuf = await headOrGet.arrayBuffer();
          if (arrayBuf.byteLength > 0 && arrayBuf.byteLength < 16 * 1024 * 1024) {
            inlineBase64Data = Buffer.from(arrayBuf).toString('base64');
            resolvedMimeType =
              contentType.startsWith('video/') || contentType.startsWith('audio/')
                ? contentType.split(';')[0]
                : videoUrl.toLowerCase().includes('.mp3')
                ? 'audio/mp3'
                : videoUrl.toLowerCase().includes('.wav')
                ? 'audio/wav'
                : 'video/mp4';
          }
        }
      } catch {
        // Fall through to URL Context + Search Grounding analysis if direct binary fetch isn't possible
      }
    }

    // Path A: Direct Media Transcription & Timed Caption Extraction
    if (inlineBase64Data) {
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: [
          {
            inlineData: {
              data: inlineBase64Data,
              mimeType: resolvedMimeType,
            },
          },
          {
            text: `Transcribe the spoken audio, dialogue, or narration from this media file${
              titleHint ? ` ("${titleHint}")` : ''
            }. Provide the full clean script and accurate timestamped caption segments (startTime and endTime in seconds, broken into natural 2 to 5 second subtitle lines). If the clip has instrumental/visual scenes without speech, provide descriptive closed-caption cues for the scenes.`,
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: scriptSchema,
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const segments = Array.isArray(parsed.segments)
        ? parsed.segments.map(
            (
              s: { startTime?: number; endTime?: number; text?: string },
              idx: number
            ) => ({
              id: `cap-${Date.now()}-${idx}`,
              startTime: typeof s.startTime === 'number' ? Number(s.startTime.toFixed(2)) : idx * 3,
              endTime:
                typeof s.endTime === 'number'
                  ? Number(s.endTime.toFixed(2))
                  : (idx + 1) * 3,
              text: String(s.text || '').trim(),
            })
          )
        : [];

      res.json({
        sourceUrl: videoUrl || 'Uploaded Media File',
        title: parsed.title || titleHint || 'Extracted Video Script',
        summary: parsed.summary || 'Transcribed directly from media stream.',
        fullScript:
          parsed.fullScript ||
          segments.map((seg: { text: string }) => seg.text).join(' '),
        segments,
      });
      return;
    }

    // Path B: Web Video URL Inspection via Gemini URL Context + Google Search Grounding
    const groundedResponse = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: `Inspect this video URL and extract its full spoken script / transcript, title, summary, and timestamped captions: ${videoUrl}
If exact verbatim captions are available on the page or via search, extract them faithfully. Break the script into natural 3-to-5 second timestamped caption segments.`,
      config: {
        tools: [{ urlContext: {} }, { googleSearch: {} }],
      },
    });

    const rawGroundedText = groundedResponse.text || '';

    // Convert grounded output into strict structured JSON schema
    const structuredResponse = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: `Convert the following extracted video transcript and information for URL "${videoUrl}" into the required JSON schema with title, summary, fullScript, and timestamped caption segments (startTime and endTime in seconds):

${rawGroundedText}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: scriptSchema,
      },
    });

    const parsed = JSON.parse((structuredResponse.text ?? '{}').trim());
    const segments = Array.isArray(parsed.segments)
      ? parsed.segments.map(
          (
            s: { startTime?: number; endTime?: number; text?: string },
            idx: number
          ) => ({
            id: `cap-${Date.now()}-${idx}`,
            startTime: typeof s.startTime === 'number' ? Number(s.startTime.toFixed(2)) : idx * 3.5,
            endTime:
              typeof s.endTime === 'number'
                ? Number(s.endTime.toFixed(2))
                : (idx + 1) * 3.5,
            text: String(s.text || '').trim(),
          })
        )
      : [];

    res.json({
      sourceUrl: videoUrl,
      title: parsed.title || 'Extracted Video Script',
      summary: parsed.summary || '',
      fullScript:
        parsed.fullScript ||
        segments.map((seg: { text: string }) => seg.text).join(' '),
      segments,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Failed to extract captions and script from video.';
    console.error('Error in /api/video/extract-script:', message);
    res.status(500).json({ error: message });
  }
});

import http from 'http';

async function startServer() {
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`KinoForge Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

