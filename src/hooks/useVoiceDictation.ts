import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createAudioContext,
  downsampleTo16kHz,
  float32ToBase64Pcm16,
} from '../lib/audio';

interface StartDictationOptions {
  languageCode: string;
  onTranscriptUpdate: (fullText: string, isFinalSegment: boolean) => void;
}

interface UseVoiceDictationReturn {
  isRecording: boolean;
  isTranscribing: boolean;
  recordingSeconds: number;
  startRecording: (opts: StartDictationOptions) => Promise<boolean>;
  stopAndTranscribe: () => Promise<string | null>;
  cancelRecording: () => void;
  errorMessage: string | null;
  clearError: () => void;
}

function appendTranscriptChunk(prev: string, chunk: string): string {
  const cleanChunk = chunk.trim();
  if (!cleanChunk) return prev;
  const cleanPrev = prev.trim();
  if (!cleanPrev) return cleanChunk;
  if (/^[,.;:!?،؛؟]/.test(cleanChunk)) {
    return `${cleanPrev}${cleanChunk}`;
  }
  return `${cleanPrev} ${cleanChunk}`;
}

export function useVoiceDictation(): UseVoiceDictationReturn {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const timerRef = useRef<number | null>(null);

  const committedTextRef = useRef('');
  const interimTextRef = useRef('');
  const onUpdateRef = useRef<((fullText: string, isFinalSegment: boolean) => void) | null>(null);
  const isReadyRef = useRef(false);
  const pendingAudioRef = useRef<string[]>([]);
  const startGenRef = useRef(0);
  const mountedRef = useRef(true);

  const cleanupResources = useCallback((sendStop: boolean) => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }

    if (sourceRef.current) {
      try {
        sourceRef.current.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      sourceRef.current = null;
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    if (inputCtxRef.current) {
      try {
        void inputCtxRef.current.close();
      } catch {
        // Ignore close error.
      }
      inputCtxRef.current = null;
    }

    const ws = wsRef.current;
    wsRef.current = null;
    isReadyRef.current = false;
    pendingAudioRef.current = [];
    if (ws) {
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        if (sendStop && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'stop' }));
        }
        ws.close();
      } catch {
        // Ignore close error.
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      startGenRef.current += 1;
      cleanupResources(true);
    };
  }, [cleanupResources]);

  const cancelRecording = useCallback(() => {
    startGenRef.current += 1;
    cleanupResources(true);
    committedTextRef.current = '';
    interimTextRef.current = '';
    onUpdateRef.current = null;
    if (mountedRef.current) {
      setIsRecording(false);
      setIsTranscribing(false);
      setRecordingSeconds(0);
    }
  }, [cleanupResources]);

  const emitTranscript = useCallback((isFinalSegment: boolean) => {
    const combined = appendTranscriptChunk(committedTextRef.current, interimTextRef.current);
    onUpdateRef.current?.(combined, isFinalSegment);
  }, []);

  const startRecording = useCallback(
    async ({ languageCode, onTranscriptUpdate }: StartDictationOptions): Promise<boolean> => {
      setErrorMessage(null);
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setErrorMessage('Voice input is not supported in this browser.');
        return false;
      }

      cancelRecording();
      const myGen = startGenRef.current;
      committedTextRef.current = '';
      interimTextRef.current = '';
      onUpdateRef.current = onTranscriptUpdate;

      // Create & unlock AudioContext directly inside the user gesture.
      let inputCtx: AudioContext;
      try {
        inputCtx = createAudioContext(16000);
        inputCtxRef.current = inputCtx;
        if (inputCtx.state === 'suspended') {
          void inputCtx.resume().catch(() => {
            // Will retry after mic grant.
          });
        }
      } catch {
        setErrorMessage('Could not initialize audio input.');
        return false;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (err) {
        if (myGen !== startGenRef.current) return false;
        cleanupResources(false);
        const name = (err as { name?: string })?.name;
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMessage('Microphone access was denied. Allow microphone access and try again.');
        } else {
          setErrorMessage('Could not access microphone for voice input.');
        }
        return false;
      }

      if (myGen !== startGenRef.current || !mountedRef.current) {
        for (const track of stream.getTracks()) track.stop();
        return false;
      }

      streamRef.current = stream;

      if (inputCtx.state === 'suspended') {
        try {
          await inputCtx.resume();
        } catch {
          // Best-effort resume.
        }
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/transcribe`);
      wsRef.current = ws;

      // Capture PCM frames immediately (buffered briefly while WS finishes handshake).
      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(2048, 1, 1);
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      sourceRef.current = source;
      processorRef.current = processor;

      processor.onaudioprocess = (event: AudioProcessingEvent) => {
        if (myGen !== startGenRef.current) return;
        const rawSamples = event.inputBuffer.getChannelData(0);
        const resampled = downsampleTo16kHz(rawSamples, inputCtx.sampleRate);
        const base64 = float32ToBase64Pcm16(resampled);

        if (isReadyRef.current && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'audio', data: base64 }));
        } else if (pendingAudioRef.current.length < 40) {
          pendingAudioRef.current.push(base64);
        }
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);

      ws.onopen = () => {
        if (myGen !== startGenRef.current) return;
        ws.send(JSON.stringify({ type: 'start', languageCode }));
      };

      ws.onmessage = (event: MessageEvent) => {
        if (myGen !== startGenRef.current) return;
        let msg: { type?: string; text?: string; message?: string };
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (msg.type === 'ready') {
          isReadyRef.current = true;
          if (pendingAudioRef.current.length > 0 && ws.readyState === WebSocket.OPEN) {
            for (const chunk of pendingAudioRef.current) {
              ws.send(JSON.stringify({ type: 'audio', data: chunk }));
            }
            pendingAudioRef.current = [];
          }
          return;
        }

        if (msg.type === 'interimTranscript' && typeof msg.text === 'string') {
          interimTextRef.current = msg.text;
          emitTranscript(false);
          return;
        }

        if (msg.type === 'transcript' && typeof msg.text === 'string') {
          committedTextRef.current = appendTranscriptChunk(committedTextRef.current, msg.text);
          interimTextRef.current = '';
          emitTranscript(true);
          return;
        }

        if (msg.type === 'error') {
          setErrorMessage(msg.message || 'Live transcription error.');
          cleanupResources(false);
          setIsRecording(false);
          setIsTranscribing(false);
          setRecordingSeconds(0);
          return;
        }

        if (msg.type === 'closed') {
          cleanupResources(false);
          setIsRecording(false);
          setIsTranscribing(false);
          setRecordingSeconds(0);
        }
      };

      ws.onerror = () => {
        if (myGen !== startGenRef.current) return;
        setErrorMessage('Connection error during voice input. Please try again.');
        cleanupResources(false);
        setIsRecording(false);
        setIsTranscribing(false);
        setRecordingSeconds(0);
      };

      ws.onclose = () => {
        if (myGen !== startGenRef.current) return;
        cleanupResources(false);
        setIsRecording(false);
        setRecordingSeconds(0);
      };

      setIsRecording(true);
      setIsTranscribing(false);
      setRecordingSeconds(0);
      const startedAt = Date.now();
      timerRef.current = window.setInterval(() => {
        if (mountedRef.current) {
          setRecordingSeconds(Math.floor((Date.now() - startedAt) / 1000));
        }
      }, 250);

      return true;
    },
    [cancelRecording, cleanupResources, emitTranscript]
  );

  const stopAndTranscribe = useCallback(async (): Promise<string | null> => {
    const myGen = startGenRef.current;

    // Brief grace window so the final trailing spoken syllable arrives over WS.
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 220));
    }

    if (myGen !== startGenRef.current) return null;

    const finalTranscript = appendTranscriptChunk(
      committedTextRef.current,
      interimTextRef.current
    ).trim();

    startGenRef.current += 1;
    cleanupResources(true);
    committedTextRef.current = '';
    interimTextRef.current = '';
    onUpdateRef.current = null;

    if (mountedRef.current) {
      setIsRecording(false);
      setIsTranscribing(false);
      setRecordingSeconds(0);
    }

    if (!finalTranscript) {
      setErrorMessage('No speech detected. Please speak clearly and try again.');
      return null;
    }

    return finalTranscript;
  }, [cleanupResources]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  return {
    isRecording,
    isTranscribing,
    recordingSeconds,
    startRecording,
    stopAndTranscribe,
    cancelRecording,
    errorMessage,
    clearError,
  };
}
