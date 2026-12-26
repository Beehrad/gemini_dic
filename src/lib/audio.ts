/**
 * Manual 16-bit PCM little-endian encoding/decoding and gapless 24kHz audio playback
 * for Gemini Live speech-to-speech translation.
 */

export function downsampleTo16kHz(samples: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === 16000) {
    return samples;
  }
  const ratio = sourceRate / 16000;
  const outputLength = Math.floor(samples.length / ratio);
  const result = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const start = i * ratio;
    const end = Math.min(samples.length, (i + 1) * ratio);
    const startIndex = Math.floor(start);
    const endIndex = Math.ceil(end);
    let sum = 0;
    let count = 0;
    for (let j = startIndex; j < endIndex; j++) {
      sum += samples[j];
      count++;
    }
    result[i] = count > 0 ? sum / count : 0;
  }
  return result;
}

export function float32ToBase64Pcm16(samples: Float32Array): string {
  const pcm16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    pcm16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const output = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const int16 = view.getInt16(i * 2, true);
    output[i] = int16 / 0x8000;
  }
  return output;
}

export function createAudioContext(preferredSampleRate: number): AudioContext {
  try {
    return new AudioContext({ sampleRate: preferredSampleRate });
  } catch {
    return new AudioContext();
  }
}

export class PcmAudioPlayer {
  private context: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private onSpeakingChange?: (speaking: boolean) => void;

  constructor(onSpeakingChange?: (speaking: boolean) => void) {
    this.onSpeakingChange = onSpeakingChange;
  }

  public ensureContext(): AudioContext {
    if (!this.context || this.context.state === 'closed') {
      this.context = createAudioContext(24000);
      this.gainNode = this.context.createGain();
      this.gainNode.gain.value = 1;
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.65;
      this.gainNode.connect(this.analyser);
      this.analyser.connect(this.context.destination);
      this.nextStartTime = 0;
    }
    if (this.context.state === 'suspended') {
      void this.context.resume().catch(() => {
        // Browser may require another user gesture if suspended externally.
      });
    }
    return this.context;
  }

  public enqueueBase64Pcm(base64: string): void {
    if (!base64) return;
    const ctx = this.ensureContext();
    if (!this.gainNode) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Best-effort resume.
      });
    }

    const samples = base64Pcm16ToFloat32(base64);
    if (samples.length === 0) return;

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gainNode);

    const now = ctx.currentTime;
    if (this.nextStartTime < now + 0.02) {
      this.nextStartTime = now + 0.04;
    }

    const startTime = this.nextStartTime;
    this.nextStartTime = startTime + buffer.duration;

    this.activeSources.add(source);
    if (this.activeSources.size === 1) {
      this.onSpeakingChange?.(true);
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.onSpeakingChange?.(false);
      }
    };

    source.start(startTime);
  }

  public interrupt(): void {
    for (const source of this.activeSources) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Source may have already finished.
      }
    }
    this.activeSources.clear();
    if (this.context) {
      this.nextStartTime = this.context.currentTime;
    } else {
      this.nextStartTime = 0;
    }
    this.onSpeakingChange?.(false);
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public getIsSpeaking(): boolean {
    return this.activeSources.size > 0;
  }

  public dispose(): void {
    this.interrupt();
    if (this.context && this.context.state !== 'closed') {
      void this.context.close();
    }
    this.context = null;
    this.gainNode = null;
    this.analyser = null;
  }
}
