import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createAudioContext,
  downsampleTo16kHz,
  float32ToBase64Pcm16,
  PcmAudioPlayer,
} from '../lib/audio';
import type { LiveConnectionState } from '../types';

export interface LiveSessionConfig {
  targetLanguageCode: string;
  echoTargetLanguage: boolean;
  voiceName: string;
  glossary: string;
}

export interface CompletedTurnPayload {
  sourceText: string;
  translatedText: string;
}

interface UseLiveTranslateOptions {
  onTurnComplete: (turn: CompletedTurnPayload) => void;
  onSessionStopped?: (elapsedSeconds: number) => void;
}

export function useLiveTranslate({
  onTurnComplete,
  onSessionStopped,
}: UseLiveTranslateOptions) {
  const [status, setStatus] = useState<LiveConnectionState>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakingOutput, setIsSpeakingOutput] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [liveInputText, setLiveInputText] = useState('');
  const [liveOutputText, setLiveOutputText] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const playerRef = useRef<PcmAudioPlayer | null>(null);
  const isMutedRef = useRef(false);
  const wsReadyRef = useRef(false);
  const statusRef = useRef<LiveConnectionState>('idle');
  const currentInputRef = useRef('');
  const currentOutputRef = useRef('');
  const turnFlushTimerRef = useRef<number | null>(null);
  const elapsedTimerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const startGenRef = useRef(0);
  const activeConfigRef = useRef<LiveSessionConfig | null>(null);
  const onTurnCompleteRef = useRef(onTurnComplete);
  const onSessionStoppedRef = useRef(onSessionStopped);

  useEffect(() => {
    onTurnCompleteRef.current = onTurnComplete;
  }, [onTurnComplete]);

  useEffect(() => {
    onSessionStoppedRef.current = onSessionStopped;
  }, [onSessionStopped]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const clearTurnFlushTimer = () => {
    if (turnFlushTimerRef.current !== null) {
      window.clearTimeout(turnFlushTimerRef.current);
      turnFlushTimerRef.current = null;
    }
  };

  const flushCurrentTurn = useCallback(() => {
    clearTurnFlushTimer();
    const sourceText = currentInputRef.current.trim();
    const translatedText = currentOutputRef.current.trim();
    currentInputRef.current = '';
    currentOutputRef.current = '';
    setLiveInputText('');
    setLiveOutputText('');
    if (sourceText || translatedText) {
      onTurnCompleteRef.current({ sourceText, translatedText });
    }
  }, []);

  const stopElapsedTimer = useCallback((): number => {
    if (elapsedTimerRef.current !== null) {
      window.clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
    if (startedAtRef.current !== null) {
      const total = Math.max(0, Math.round((Date.now() - startedAtRef.current) / 1000));
      startedAtRef.current = null;
      return total;
    }
    return 0;
  }, []);

  const cleanupMedia = useCallback(() => {
    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current && inputCtxRef.current.state !== 'closed') {
      void inputCtxRef.current.close();
      inputCtxRef.current = null;
    }
    inputAnalyserRef.current = null;
  }, []);

  const stop = useCallback(() => {
    startGenRef.current += 1;
    flushCurrentTurn();
    wsReadyRef.current = false;
    activeConfigRef.current = null;

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'stop' }));
        } catch {
          // Ignore send failure during close.
        }
      }
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        // Ignore close failure.
      }
    }

    cleanupMedia();
    playerRef.current?.interrupt();
    setIsSpeakingOutput(false);
    setIsMuted(false);

    const sessionDuration = stopElapsedTimer();
    setElapsedSeconds(0);
    setStatus('idle');
    if (sessionDuration > 0) {
      onSessionStoppedRef.current?.(sessionDuration);
    }
  }, [cleanupMedia, flushCurrentTurn, stopElapsedTimer]);

  const start = useCallback(
    async (config: LiveSessionConfig) => {
      stop();
      const myGen = startGenRef.current;
      setErrorMessage(null);
      setStatus('connecting');
      activeConfigRef.current = config;

      if (!playerRef.current) {
        playerRef.current = new PcmAudioPlayer((speaking) => {
          setIsSpeakingOutput(speaking);
          if (speaking && statusRef.current === 'listening') {
            setStatus('translating');
          } else if (!speaking && statusRef.current === 'translating') {
            setStatus('listening');
          }
        });
      }
      // Create and unlock both output and input AudioContexts inside the user gesture
      // so strict browsers never leave capture or playback suspended.
      playerRef.current.ensureContext();
      const inputCtx = createAudioContext(16000);
      inputCtxRef.current = inputCtx;
      if (inputCtx.state === 'suspended') {
        void inputCtx.resume().catch(() => {
          // Best-effort resume.
        });
      }

      // Request microphone access.
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
      } catch (err) {
        if (myGen !== startGenRef.current) return;
        cleanupMedia();
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Microphone permission was denied. Allow microphone access in your browser settings and try again.'
            : err instanceof DOMException && err.name === 'NotFoundError'
              ? 'No microphone was found on this device.'
              : 'Unable to access microphone. Check your audio device and permissions.';
        setErrorMessage(msg);
        setStatus('error');
        return;
      }

      if (myGen !== startGenRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live-translate`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (myGen !== startGenRef.current) {
          ws.close();
          return;
        }
        ws.send(
          JSON.stringify({
            type: 'start',
            targetLanguageCode: config.targetLanguageCode,
            echoTargetLanguage: config.echoTargetLanguage,
            voiceName: config.voiceName,
            glossary: config.glossary,
          })
        );
      };

      ws.onmessage = (event) => {
        if (myGen !== startGenRef.current) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        const type = msg.type;
        if (type === 'ready') {
          wsReadyRef.current = true;
          setStatus('listening');
          startedAtRef.current = Date.now();
          setElapsedSeconds(0);
          if (elapsedTimerRef.current !== null) {
            window.clearInterval(elapsedTimerRef.current);
          }
          elapsedTimerRef.current = window.setInterval(() => {
            if (startedAtRef.current !== null) {
              setElapsedSeconds(Math.floor((Date.now() - startedAtRef.current) / 1000));
            }
          }, 1000);

          // Connect mic stream to the gesture-unlocked input AudioContext.
          try {
            const ctx = inputCtxRef.current;
            if (!ctx || ctx.state === 'closed') {
              throw new Error('Input AudioContext closed');
            }
            if (ctx.state === 'suspended') {
              void ctx.resume().catch(() => {
                // Best-effort resume.
              });
            }
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 128;
            analyser.smoothingTimeConstant = 0.7;
            inputAnalyserRef.current = analyser;

            const processor = ctx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;

            source.connect(analyser);
            analyser.connect(processor);
            // Connect to a silent gain node so onaudioprocess fires without mic loopback.
            const muteGain = ctx.createGain();
            muteGain.gain.value = 0;
            processor.connect(muteGain);
            muteGain.connect(ctx.destination);

            processor.onaudioprocess = (audioEvent) => {
              if (myGen !== startGenRef.current || !wsReadyRef.current || isMutedRef.current) return;
              const socket = wsRef.current;
              if (!socket || socket.readyState !== WebSocket.OPEN) return;
              const channelData = audioEvent.inputBuffer.getChannelData(0);
              const resampled = downsampleTo16kHz(channelData, ctx.sampleRate);
              const base64 = float32ToBase64Pcm16(resampled);
              socket.send(JSON.stringify({ type: 'audio', data: base64 }));
            };
          } catch {
            setErrorMessage('Could not initialize microphone audio processing.');
            stop();
            setStatus('error');
          }
          return;
        }

        if (type === 'inputTranscript' && typeof msg.text === 'string') {
          currentInputRef.current += msg.text;
          setLiveInputText(currentInputRef.current);
          clearTurnFlushTimer();
          return;
        }

        if (type === 'outputTranscript' && typeof msg.text === 'string') {
          currentOutputRef.current += msg.text;
          setLiveOutputText(currentOutputRef.current);
          clearTurnFlushTimer();
          if (statusRef.current === 'listening') {
            setStatus('translating');
          }
          return;
        }

        if (type === 'audio' && typeof msg.data === 'string') {
          playerRef.current?.enqueueBase64Pcm(msg.data);
          return;
        }

        if (type === 'interrupted') {
          playerRef.current?.interrupt();
          flushCurrentTurn();
          if (wsReadyRef.current) {
            setStatus('listening');
          }
          return;
        }

        if (type === 'turnComplete') {
          clearTurnFlushTimer();
          // Brief grace window so trailing transcript chunks stay grouped with the same turn.
          turnFlushTimerRef.current = window.setTimeout(() => {
            flushCurrentTurn();
            if (wsReadyRef.current && !playerRef.current?.getIsSpeaking()) {
              setStatus('listening');
            }
          }, 350);
          return;
        }

        if (type === 'error') {
          const errText =
            typeof msg.message === 'string' && msg.message
              ? msg.message
              : 'Live translation error occurred.';
          setErrorMessage(errText);
          wsReadyRef.current = false;
          cleanupMedia();
          stopElapsedTimer();
          playerRef.current?.interrupt();
          setStatus('error');
          return;
        }

        if (type === 'closed') {
          if (statusRef.current !== 'idle' && statusRef.current !== 'error') {
            const code = typeof msg.code === 'number' ? msg.code : 1000;
            const reason = typeof msg.reason === 'string' ? msg.reason : '';
            flushCurrentTurn();
            wsReadyRef.current = false;
            cleanupMedia();
            const dur = stopElapsedTimer();
            setElapsedSeconds(0);
            if (code !== 1000 && code !== 1005) {
              setErrorMessage(reason || `Connection closed unexpectedly (code ${code}).`);
              setStatus('error');
            } else {
              setStatus('idle');
            }
            if (dur > 0) {
              onSessionStoppedRef.current?.(dur);
            }
          }
        }
      };

      ws.onerror = () => {
        if (myGen !== startGenRef.current) return;
        setErrorMessage('Could not connect to the live translation server.');
        wsReadyRef.current = false;
        cleanupMedia();
        stopElapsedTimer();
        setStatus('error');
      };

      ws.onclose = () => {
        if (myGen !== startGenRef.current) return;
        if (wsRef.current === ws) {
          wsRef.current = null;
          if (wsReadyRef.current) {
            flushCurrentTurn();
            wsReadyRef.current = false;
            cleanupMedia();
            const dur = stopElapsedTimer();
            setElapsedSeconds(0);
            setStatus('idle');
            if (dur > 0) {
              onSessionStoppedRef.current?.(dur);
            }
          }
        }
      };
    },
    [cleanupMedia, flushCurrentTurn, stop, stopElapsedTimer]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  const clearError = useCallback(() => {
    setErrorMessage(null);
    if (statusRef.current === 'error') {
      setStatus('idle');
    }
  }, []);

  const reconnectWithConfig = useCallback(
    (config: LiveSessionConfig) => {
      if (statusRef.current === 'listening' || statusRef.current === 'translating' || statusRef.current === 'connecting') {
        void start(config);
      }
    },
    [start]
  );

  const getInputAnalyser = useCallback(() => inputAnalyserRef.current, []);
  const getOutputAnalyser = useCallback(() => playerRef.current?.getAnalyser() ?? null, []);

  useEffect(() => {
    return () => {
      clearTurnFlushTimer();
      stopElapsedTimer();
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      cleanupMedia();
      playerRef.current?.dispose();
      playerRef.current = null;
    };
  }, [cleanupMedia, stopElapsedTimer]);

  return {
    status,
    isLive: status === 'listening' || status === 'translating' || status === 'connecting',
    isMuted,
    isSpeakingOutput,
    errorMessage,
    liveInputText,
    liveOutputText,
    elapsedSeconds,
    start,
    stop,
    toggleMute,
    clearError,
    reconnectWithConfig,
    getInputAnalyser,
    getOutputAnalyser,
  };
}
