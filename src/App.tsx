import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Mic,
  MicOff,
  Save,
  Square,
  X,
} from 'lucide-react';
import { auth, googleProvider, testConnection } from './lib/firebase';
import {
  deleteConversationFromStore,
  ensureUserProfile,
  listConversationTurns,
  listUserConversations,
  makeEntityId,
  renameConversationInStore,
  saveEntireConversationBatch,
  saveTurnAtomically,
  updateConversationDurationInStore,
  updateConversationSettingsInStore,
  updateUserPreferences,
} from './lib/historyStore';
import {
  FALLBACK_VOICES,
  formatDuration,
  getLanguageName,
} from './lib/languages';
import type { VoicePreset } from './lib/languages';
import type { ConversationRecord, TurnRecord } from './types';
import { useLiveTranslate } from './hooks/useLiveTranslate';
import type { CompletedTurnPayload } from './hooks/useLiveTranslate';
import { useVoiceDictation } from './hooks/useVoiceDictation';
import { HistorySidebar } from './components/HistorySidebar';
import { TranslatorToolbar } from './components/TranslatorToolbar';
import type { TranslatorMode } from './components/TranslatorToolbar';
import { DualPanelTranslator } from './components/DualPanelTranslator';
import { TranscriptStream } from './components/TranscriptStream';
import { WaveformBar } from './components/WaveformBar';

function createDraftConversation(
  ownerId: string,
  sourceLanguageCode: string,
  targetLanguageCode: string,
  voiceName: string,
  glossary: string
): ConversationRecord {
  return {
    id: makeEntityId('conv'),
    ownerId,
    title: 'Untitled conversation',
    sourceLanguageCode,
    targetLanguageCode,
    voiceName,
    turnCount: 0,
    durationSeconds: 0,
    previewOriginal: '',
    previewTranslated: '',
    glossary,
    createdAt: null,
    updatedAt: null,
  };
}

function buildAutoTitle(text: string, targetLanguageCode: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) {
    return `${getLanguageName(targetLanguageCode)} session`;
  }
  const words = clean.split(' ');
  const clipped = words.slice(0, 7).join(' ');
  return clipped.length > 64 ? `${clipped.slice(0, 61)}...` : clipped;
}

const MAX_UNDO_HISTORY = 60;

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isLoadingTurns, setIsLoadingTurns] = useState(false);
  const [activeConversation, setActiveConversation] = useState<ConversationRecord>(() =>
    createDraftConversation('guest', 'auto', 'es', 'mirror', '')
  );
  const [isPersisted, setIsPersisted] = useState(false);
  const [turns, setTurns] = useState<TurnRecord[]>([]);

  const [sourceLanguageCode, setSourceLanguageCode] = useState('auto');
  const [targetLanguageCode, setTargetLanguageCode] = useState('es');
  const [voiceName, setVoiceName] = useState('mirror');
  const [echoTargetLanguage, setEchoTargetLanguage] = useState(false);
  const [glossary, setGlossary] = useState('');
  const [voices, setVoices] = useState<VoicePreset[]>(FALLBACK_VOICES);

  const [mode, setMode] = useState<TranslatorMode>('write');

  // Dual-panel state for Writing translate & Voice input modes
  const [panelSourceText, setPanelSourceText] = useState('');
  const [panelTranslatedText, setPanelTranslatedText] = useState('');
  const [panelDetectedLang, setPanelDetectedLang] = useState('auto');
  const [isTranslatingText, setIsTranslatingText] = useState(false);
  const [savedPanelSignature, setSavedPanelSignature] = useState('');
  const [isSavingPanel, setIsSavingPanel] = useState(false);
  const [undoState, setUndoState] = useState<{ items: string[]; index: number }>({
    items: [''],
    index: 0,
  });

  const [activeAudioKey, setActiveAudioKey] = useState<string | null>(null);
  const [loadingAudioKey, setLoadingAudioKey] = useState<string | null>(null);

  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'info'; message: string } | null>(null);
  const [isSavingGuestSession, setIsSavingGuestSession] = useState(false);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const activeAudioKeyRef = useRef<string | null>(null);

  const translateTimerRef = useRef<number | null>(null);
  const translateGenRef = useRef(0);
  const translateAbortRef = useRef<AbortController | null>(null);
  const lastHistoryPushRef = useRef(0);

  // Refs for callbacks inside useLiveTranslate to prevent stale closures.
  const userRef = useRef<User | null>(null);
  const activeConvRef = useRef<ConversationRecord>(activeConversation);
  const isPersistedRef = useRef(isPersisted);
  const turnsRef = useRef<TurnRecord[]>(turns);
  const sourceLangRef = useRef(sourceLanguageCode);
  const targetLangRef = useRef(targetLanguageCode);
  const voiceRef = useRef(voiceName);
  const glossaryRef = useRef(glossary);
  const elapsedRef = useRef(0);

  useEffect(() => {
    userRef.current = user;
  }, [user]);
  useEffect(() => {
    activeConvRef.current = activeConversation;
  }, [activeConversation]);
  useEffect(() => {
    isPersistedRef.current = isPersisted;
  }, [isPersisted]);
  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);
  useEffect(() => {
    sourceLangRef.current = sourceLanguageCode;
  }, [sourceLanguageCode]);
  useEffect(() => {
    targetLangRef.current = targetLanguageCode;
  }, [targetLanguageCode]);
  useEffect(() => {
    voiceRef.current = voiceName;
  }, [voiceName]);
  useEffect(() => {
    glossaryRef.current = glossary;
  }, [glossary]);

  const showNotice = useCallback((kind: 'error' | 'info', message: string) => {
    setNotice({ kind, message });
    if (kind === 'info') {
      window.setTimeout(() => {
        setNotice((prev) => (prev?.message === message ? null : prev));
      }, 3000);
    }
  }, []);

  const stopActiveAudio = useCallback(() => {
    if (audioElRef.current) {
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current.pause();
      audioElRef.current = null;
    }
    activeAudioKeyRef.current = null;
    setActiveAudioKey(null);
    setLoadingAudioKey(null);
  }, []);

  useEffect(() => {
    const cache = audioCacheRef.current;
    return () => {
      if (translateTimerRef.current !== null) {
        window.clearTimeout(translateTimerRef.current);
      }
      if (translateAbortRef.current) {
        translateAbortRef.current.abort();
      }
      if (audioElRef.current) {
        audioElRef.current.pause();
        audioElRef.current = null;
      }
      for (const url of cache.values()) {
        URL.revokeObjectURL(url);
      }
      cache.clear();
    };
  }, []);

  // Boot connectivity check and voice preset list fetch.
  useEffect(() => {
    void testConnection();
    let cancelled = false;
    fetch('/api/voices')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && Array.isArray(data.voices) && data.voices.length > 0) {
          setVoices(data.voices as VoicePreset[]);
        }
      })
      .catch(() => {
        // Keep documented fallback voice presets.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Auth subscription + initial history fetch.
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (nextUser) {
        setIsLoadingHistory(true);
        try {
          const [profile, loadedConvs] = await Promise.all([
            ensureUserProfile(nextUser),
            listUserConversations(nextUser.uid),
          ]);
          setConversations(loadedConvs);
          if (profile) {
            if (!isPersistedRef.current && turnsRef.current.length === 0) {
              setTargetLanguageCode(profile.defaultTargetLanguage || 'es');
              setVoiceName(profile.defaultVoice || 'mirror');
              setActiveConversation(
                createDraftConversation(
                  nextUser.uid,
                  sourceLangRef.current,
                  profile.defaultTargetLanguage || 'es',
                  profile.defaultVoice || 'mirror',
                  glossaryRef.current
                )
              );
            }
          }
        } catch {
          showNotice('error', 'Could not load saved conversation history from Firestore.');
        } finally {
          setIsLoadingHistory(false);
        }
      } else {
        setConversations([]);
        setIsLoadingHistory(false);
      }
    });
    return unsubscribe;
  }, [showNotice]);

  const handleTurnComplete = useCallback(
    async (payload: CompletedTurnPayload & { sourceLanguageCode?: string }) => {
      const currentUser = userRef.current;
      const currentConv = activeConvRef.current;
      const nextOrder = turnsRef.current.length;
      const srcLang = payload.sourceLanguageCode || sourceLangRef.current;
      const tgtLang = targetLangRef.current;
      const voice = voiceRef.current;
      const gloss = glossaryRef.current;

      const newTurn: TurnRecord = {
        id: makeEntityId('turn'),
        conversationId: currentConv.id,
        ownerId: currentUser?.uid || 'guest',
        sourceText: payload.sourceText,
        translatedText: payload.translatedText,
        sourceLanguageCode: srcLang,
        targetLanguageCode: tgtLang,
        order: nextOrder,
        createdAt: null,
        localTimestamp: new Date().toISOString(),
      };

      const shouldAutoTitle =
        currentConv.title === 'Untitled conversation' &&
        (payload.sourceText || payload.translatedText);
      const nextTitle = shouldAutoTitle
        ? buildAutoTitle(payload.sourceText || payload.translatedText, tgtLang)
        : currentConv.title;

      const updatedConv: ConversationRecord = {
        ...currentConv,
        ownerId: currentUser?.uid || currentConv.ownerId,
        title: nextTitle,
        sourceLanguageCode: srcLang,
        targetLanguageCode: tgtLang,
        voiceName: voice,
        glossary: gloss,
        turnCount: nextOrder + 1,
        durationSeconds: Math.max(currentConv.durationSeconds, elapsedRef.current),
        previewOriginal: payload.sourceText.slice(0, 240) || currentConv.previewOriginal,
        previewTranslated: payload.translatedText.slice(0, 240) || currentConv.previewTranslated,
      };

      setTurns((prev) => [...prev, newTurn]);
      setActiveConversation(updatedConv);
      turnsRef.current = [...turnsRef.current, newTurn];
      activeConvRef.current = updatedConv;

      if (!currentUser) return;

      const wasNew = !isPersistedRef.current;
      try {
        await saveTurnAtomically({
          uid: currentUser.uid,
          conversation: updatedConv,
          isNewConversation: wasNew,
          turn: newTurn,
          autoTitleIfUntitled: shouldAutoTitle ? nextTitle : undefined,
        });
        if (wasNew) {
          setIsPersisted(true);
          isPersistedRef.current = true;
        }
        setConversations((prev) => {
          const exists = prev.some((c) => c.id === updatedConv.id);
          const refreshed = {
            ...updatedConv,
            updatedAt: {
              toMillis: () => Date.now(),
              toDate: () => new Date(),
            } as ConversationRecord['updatedAt'],
          };
          if (exists) {
            return [refreshed, ...prev.filter((c) => c.id !== updatedConv.id)];
          }
          return [refreshed, ...prev];
        });
      } catch {
        showNotice('error', 'Failed to save translation turn to cloud history.');
      }
    },
    [showNotice]
  );

  const handleSessionStopped = useCallback(async (sessionSeconds: number) => {
    const currentUser = userRef.current;
    const currentConv = activeConvRef.current;
    if (!currentUser || !isPersistedRef.current || sessionSeconds <= 0) return;
    const totalDuration = Math.min(86400, currentConv.durationSeconds + sessionSeconds);
    const updated = { ...currentConv, durationSeconds: totalDuration };
    setActiveConversation(updated);
    activeConvRef.current = updated;
    setConversations((prev) =>
      prev.map((c) => (c.id === updated.id ? { ...c, durationSeconds: totalDuration } : c))
    );
    try {
      await updateConversationDurationInStore(currentConv.id, totalDuration);
    } catch {
      // Non-blocking duration sync.
    }
  }, []);

  const live = useLiveTranslate({
    onTurnComplete: handleTurnComplete,
    onSessionStopped: handleSessionStopped,
  });

  const dictation = useVoiceDictation();

  useEffect(() => {
    elapsedRef.current = activeConversation.durationSeconds + live.elapsedSeconds;
  }, [activeConversation.durationSeconds, live.elapsedSeconds]);

  const makePanelSignature = useCallback(
    (src: string, tgt: string, srcLang: string, tgtLang: string) =>
      `${srcLang}->${tgtLang}::${src.trim()}::${tgt.trim()}`,
    []
  );

  const runPanelTranslation = useCallback(
    async (
      rawText: string,
      opts?: {
        sourceLangOverride?: string;
        targetLangOverride?: string;
        glossaryOverride?: string;
        autoSave?: boolean;
        clearPrevious?: boolean;
      }
    ): Promise<boolean> => {
      const text = rawText.trim();
      const srcLang = opts?.sourceLangOverride ?? sourceLangRef.current;
      const tgtLang = opts?.targetLangOverride ?? targetLangRef.current;
      const gloss = opts?.glossaryOverride ?? glossaryRef.current;

      if (translateTimerRef.current !== null) {
        window.clearTimeout(translateTimerRef.current);
        translateTimerRef.current = null;
      }
      if (translateAbortRef.current) {
        translateAbortRef.current.abort();
      }

      if (!text) {
        translateGenRef.current += 1;
        setPanelTranslatedText('');
        setPanelDetectedLang('auto');
        setIsTranslatingText(false);
        return false;
      }

      if (opts?.clearPrevious) {
        setPanelTranslatedText('');
        setSavedPanelSignature('');
      }

      const myGen = ++translateGenRef.current;
      const controller = new AbortController();
      translateAbortRef.current = controller;
      setIsTranslatingText(true);

      try {
        const res = await fetch('/api/translate-text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            text,
            sourceLanguageCode: srcLang,
            targetLanguageCode: tgtLang,
            glossary: gloss,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          detectedLanguageCode?: string;
          translatedText?: string;
          error?: string;
        } | null;

        if (myGen !== translateGenRef.current) return false;

        if (!res.ok || !data?.translatedText) {
          showNotice('error', data?.error || 'Could not translate text. Please try again.');
          return false;
        }

        const detected = data.detectedLanguageCode || srcLang;
        setPanelDetectedLang(detected);
        setPanelTranslatedText(data.translatedText);

        if (opts?.autoSave) {
          const sig = makePanelSignature(text, data.translatedText, detected, tgtLang);
          await handleTurnComplete({
            sourceText: text,
            translatedText: data.translatedText,
            sourceLanguageCode: detected,
          });
          if (myGen === translateGenRef.current) {
            setSavedPanelSignature(sig);
          }
        }
        return true;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return false;
        if (myGen === translateGenRef.current) {
          showNotice('error', 'Network error while translating text. Please try again.');
        }
        return false;
      } finally {
        if (myGen === translateGenRef.current) {
          setIsTranslatingText(false);
        }
      }
    },
    [handleTurnComplete, makePanelSignature, showNotice]
  );

  const pushUndoSnapshot = useCallback((nextText: string, force = false) => {
    const now = Date.now();
    setUndoState((prev) => {
      const current = prev.items[prev.index] ?? '';
      if (current === nextText) return prev;
      const shouldCoalesce =
        !force &&
        now - lastHistoryPushRef.current < 900 &&
        Math.abs(nextText.length - current.length) <= 4 &&
        prev.index > 0;
      lastHistoryPushRef.current = now;
      if (shouldCoalesce) {
        const items = prev.items.slice(0, prev.index + 1);
        items[prev.index] = nextText;
        return { items, index: prev.index };
      }
      const nextItems = prev.items.slice(0, prev.index + 1);
      nextItems.push(nextText);
      if (nextItems.length > MAX_UNDO_HISTORY) {
        nextItems.shift();
      }
      return { items: nextItems, index: nextItems.length - 1 };
    });
  }, []);

  const schedulePanelTranslate = useCallback(
    (nextText: string, delayMs = 550) => {
      if (translateTimerRef.current !== null) {
        window.clearTimeout(translateTimerRef.current);
        translateTimerRef.current = null;
      }
      if (!nextText.trim()) {
        if (translateAbortRef.current) translateAbortRef.current.abort();
        translateGenRef.current += 1;
        setPanelTranslatedText('');
        setPanelDetectedLang('auto');
        setIsTranslatingText(false);
        return;
      }
      translateTimerRef.current = window.setTimeout(() => {
        translateTimerRef.current = null;
        void runPanelTranslation(nextText);
      }, delayMs);
    },
    [runPanelTranslation]
  );

  const handleChangePanelSource = useCallback(
    (nextText: string) => {
      setPanelSourceText(nextText);
      pushUndoSnapshot(nextText, false);
      schedulePanelTranslate(nextText);
    },
    [pushUndoSnapshot, schedulePanelTranslate]
  );

  const handleClearPanel = useCallback(() => {
    stopActiveAudio();
    if (dictation.isRecording) {
      dictation.cancelRecording();
    }
    if (translateTimerRef.current !== null) {
      window.clearTimeout(translateTimerRef.current);
      translateTimerRef.current = null;
    }
    if (translateAbortRef.current) {
      translateAbortRef.current.abort();
    }
    translateGenRef.current += 1;
    setPanelSourceText('');
    setPanelTranslatedText('');
    setPanelDetectedLang('auto');
    setIsTranslatingText(false);
    pushUndoSnapshot('', true);
  }, [dictation, pushUndoSnapshot, stopActiveAudio]);

  const handleUndoPanel = useCallback(() => {
    if (undoState.index <= 0) return;
    const nextIndex = undoState.index - 1;
    const nextValue = undoState.items[nextIndex] ?? '';
    setUndoState((prev) => ({ ...prev, index: nextIndex }));
    setPanelSourceText(nextValue);
    schedulePanelTranslate(nextValue);
  }, [schedulePanelTranslate, undoState]);

  const handleRedoPanel = useCallback(() => {
    if (undoState.index >= undoState.items.length - 1) return;
    const nextIndex = undoState.index + 1;
    const nextValue = undoState.items[nextIndex] ?? '';
    setUndoState((prev) => ({ ...prev, index: nextIndex }));
    setPanelSourceText(nextValue);
    schedulePanelTranslate(nextValue);
  }, [schedulePanelTranslate, undoState]);

  const handleSaveCurrentPanel = useCallback(async () => {
    const src = panelSourceText.trim();
    const tgt = panelTranslatedText.trim();
    if (!src || !tgt) return;
    const effectiveSrcLang =
      sourceLanguageCode === 'auto' && panelDetectedLang && panelDetectedLang !== 'auto'
        ? panelDetectedLang
        : sourceLanguageCode;
    const sig = makePanelSignature(src, tgt, effectiveSrcLang, targetLanguageCode);
    if (sig === savedPanelSignature) return;
    setIsSavingPanel(true);
    try {
      await handleTurnComplete({
        sourceText: src,
        translatedText: tgt,
        sourceLanguageCode: effectiveSrcLang,
      });
      setSavedPanelSignature(sig);
      showNotice('info', userRef.current ? 'Saved to history.' : 'Added to local session.');
    } finally {
      setIsSavingPanel(false);
    }
  }, [
    handleTurnComplete,
    makePanelSignature,
    panelDetectedLang,
    panelSourceText,
    panelTranslatedText,
    savedPanelSignature,
    showNotice,
    sourceLanguageCode,
    targetLanguageCode,
  ]);

  const handleToggleVoiceRecord = useCallback(async () => {
    stopActiveAudio();
    if (live.isLive) {
      live.stop();
    }
    dictation.clearError();
    if (dictation.isRecording) {
      const transcript = await dictation.stopAndTranscribe();
      if (transcript) {
        setPanelSourceText(transcript);
        pushUndoSnapshot(transcript, true);
        await runPanelTranslation(transcript, { autoSave: true });
      }
      return;
    }

    // Preserve previous text in undo history before streaming the new utterance.
    if (panelSourceText.trim()) {
      pushUndoSnapshot(panelSourceText, true);
    }
    setPanelSourceText('');
    setPanelTranslatedText('');
    setSavedPanelSignature('');

    await dictation.startRecording({
      languageCode: sourceLangRef.current,
      onTranscriptUpdate: (fullText, isFinalSegment) => {
        setPanelSourceText(fullText);
        // Translate in parallel while the user is still talking!
        schedulePanelTranslate(fullText, isFinalSegment ? 220 : 450);
      },
    });
  }, [
    dictation,
    live,
    panelSourceText,
    pushUndoSnapshot,
    runPanelTranslation,
    schedulePanelTranslate,
    stopActiveAudio,
  ]);

  const handleStartLive = useCallback(() => {
    stopActiveAudio();
    if (dictation.isRecording) {
      dictation.cancelRecording();
    }
    setMode('live');
    void live.start({
      targetLanguageCode,
      echoTargetLanguage,
      voiceName,
      glossary,
    });
  }, [dictation, echoTargetLanguage, glossary, live, stopActiveAudio, targetLanguageCode, voiceName]);

  const handleChangeMode = useCallback(
    (nextMode: TranslatorMode) => {
      stopActiveAudio();
      if (nextMode !== 'live' && live.isLive) {
        live.stop();
      }
      if (nextMode !== 'voice-input' && dictation.isRecording) {
        dictation.cancelRecording();
      }
      setMode(nextMode);
      live.clearError();
      dictation.clearError();
    },
    [dictation, live, stopActiveAudio]
  );

  const handleSpeakText = useCallback(
    async (key: string, text: string, languageCode: string) => {
      const cleanText = text.trim();
      if (!cleanText) return;

      if (activeAudioKeyRef.current === key) {
        stopActiveAudio();
        return;
      }

      stopActiveAudio();
      activeAudioKeyRef.current = key;
      const selectedVoice = voiceRef.current || 'mirror';
      const cacheKey = `${key}::${selectedVoice}::${languageCode}::${cleanText}`;

      const playUrl = (url: string) => {
        if (activeAudioKeyRef.current !== key) return;
        const audio = new Audio(url);
        audioElRef.current = audio;
        setLoadingAudioKey(null);
        setActiveAudioKey(key);
        audio.onended = () => {
          if (audioElRef.current === audio) {
            audioElRef.current = null;
            activeAudioKeyRef.current = null;
            setActiveAudioKey(null);
          }
        };
        audio.onerror = () => {
          if (audioElRef.current === audio) {
            audioElRef.current = null;
            activeAudioKeyRef.current = null;
            setActiveAudioKey(null);
            showNotice('error', 'Could not play synthesized audio.');
          }
        };
        void audio.play().catch(() => {
          if (audioElRef.current === audio) {
            audioElRef.current = null;
            activeAudioKeyRef.current = null;
            setActiveAudioKey(null);
            showNotice('error', 'Audio playback was blocked by your browser.');
          }
        });
      };

      const cached = audioCacheRef.current.get(cacheKey);
      if (cached) {
        playUrl(cached);
        return;
      }

      setLoadingAudioKey(key);
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: cleanText,
            languageCode,
            voiceName: selectedVoice,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          audio?: string;
          mimeType?: string;
          error?: string;
        } | null;
        if (activeAudioKeyRef.current !== key) return;
        if (!res.ok || !data?.audio) {
          stopActiveAudio();
          showNotice('error', data?.error || 'Could not generate speech audio.');
          return;
        }

        const binary = atob(data.audio);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
        const url = URL.createObjectURL(blob);
        audioCacheRef.current.set(cacheKey, url);
        playUrl(url);
      } catch {
        if (activeAudioKeyRef.current === key) {
          stopActiveAudio();
          showNotice('error', 'Network error while generating audio.');
        }
      }
    },
    [showNotice, stopActiveAudio]
  );

  const handleNewConversation = useCallback(() => {
    stopActiveAudio();
    live.stop();
    live.clearError();
    dictation.cancelRecording();
    dictation.clearError();
    const draft = createDraftConversation(
      user?.uid || 'guest',
      sourceLanguageCode,
      targetLanguageCode,
      voiceName,
      glossary
    );
    setActiveConversation(draft);
    setIsPersisted(false);
    setTurns([]);
    setPanelSourceText('');
    setPanelTranslatedText('');
    setPanelDetectedLang('auto');
    setSavedPanelSignature('');
    setUndoState({ items: [''], index: 0 });
    setIsEditingTitle(false);
  }, [dictation, glossary, live, sourceLanguageCode, stopActiveAudio, targetLanguageCode, user, voiceName]);

  const handleSelectConversation = useCallback(
    async (conv: ConversationRecord) => {
      if (!user) return;
      stopActiveAudio();
      live.stop();
      live.clearError();
      dictation.cancelRecording();
      setActiveConversation(conv);
      setIsPersisted(true);
      setSourceLanguageCode(conv.sourceLanguageCode);
      setTargetLanguageCode(conv.targetLanguageCode);
      setVoiceName(conv.voiceName);
      setGlossary(conv.glossary || '');
      setIsEditingTitle(false);
      setIsLoadingTurns(true);
      try {
        const loaded = await listConversationTurns(conv.id, user.uid);
        setTurns(loaded);
        if (loaded.length > 0 && mode !== 'live') {
          const last = loaded[loaded.length - 1];
          setPanelSourceText(last.sourceText);
          setPanelTranslatedText(last.translatedText);
          setPanelDetectedLang(last.sourceLanguageCode);
          setSavedPanelSignature(
            makePanelSignature(
              last.sourceText,
              last.translatedText,
              last.sourceLanguageCode,
              last.targetLanguageCode
            )
          );
          setUndoState({ items: [last.sourceText], index: 0 });
        }
      } catch {
        showNotice('error', 'Could not load turns for this conversation.');
        setTurns([]);
      } finally {
        setIsLoadingTurns(false);
      }
    },
    [dictation, live, makePanelSignature, mode, showNotice, stopActiveAudio, user]
  );

  const handleDeleteConversation = useCallback(
    async (conversationId: string) => {
      if (!user) return;
      if (activeConversation.id === conversationId) {
        stopActiveAudio();
        live.stop();
      }
      try {
        await deleteConversationFromStore(conversationId, user.uid);
        setConversations((prev) => prev.filter((c) => c.id !== conversationId));
        if (activeConversation.id === conversationId) {
          handleNewConversation();
        }
        showNotice('info', 'Conversation deleted.');
      } catch {
        showNotice('error', 'Could not delete conversation.');
      }
    },
    [activeConversation.id, handleNewConversation, live, showNotice, stopActiveAudio, user]
  );

  const persistSettingsIfNeeded = useCallback(
    (next: {
      sourceLanguageCode: string;
      targetLanguageCode: string;
      voiceName: string;
      glossary: string;
    }) => {
      if (!user) return;
      void updateUserPreferences(user.uid, next.targetLanguageCode, next.voiceName).catch(() => {
        // Preference sync is best-effort.
      });
      if (isPersisted) {
        void updateConversationSettingsInStore(activeConversation.id, next).catch(() => {
          // Non-blocking settings sync.
        });
        setConversations((prev) =>
          prev.map((c) => (c.id === activeConversation.id ? { ...c, ...next } : c))
        );
      }
    },
    [activeConversation.id, isPersisted, user]
  );

  const handleChangeSourceLanguage = (code: string) => {
    stopActiveAudio();
    sourceLangRef.current = code;
    setSourceLanguageCode(code);
    setActiveConversation((prev) => ({ ...prev, sourceLanguageCode: code }));
    persistSettingsIfNeeded({
      sourceLanguageCode: code,
      targetLanguageCode,
      voiceName,
      glossary,
    });
    if (mode !== 'live' && panelSourceText.trim()) {
      void runPanelTranslation(panelSourceText, {
        sourceLangOverride: code,
        clearPrevious: true,
      });
    }
  };

  const handleChangeTargetLanguage = (code: string) => {
    stopActiveAudio();
    targetLangRef.current = code;
    setTargetLanguageCode(code);
    setActiveConversation((prev) => ({ ...prev, targetLanguageCode: code }));
    persistSettingsIfNeeded({
      sourceLanguageCode,
      targetLanguageCode: code,
      voiceName,
      glossary,
    });
    if (live.isLive) {
      live.reconnectWithConfig({
        targetLanguageCode: code,
        echoTargetLanguage,
        voiceName,
        glossary,
      });
    } else if (mode !== 'live' && panelSourceText.trim()) {
      void runPanelTranslation(panelSourceText, {
        targetLangOverride: code,
        clearPrevious: true,
      });
    }
  };

  const handleSwapLanguages = () => {
    if (sourceLanguageCode === 'auto') return;
    stopActiveAudio();
    const nextSource = targetLanguageCode;
    const nextTarget = sourceLanguageCode;
    sourceLangRef.current = nextSource;
    targetLangRef.current = nextTarget;
    setSourceLanguageCode(nextSource);
    setTargetLanguageCode(nextTarget);
    setActiveConversation((prev) => ({
      ...prev,
      sourceLanguageCode: nextSource,
      targetLanguageCode: nextTarget,
    }));
    persistSettingsIfNeeded({
      sourceLanguageCode: nextSource,
      targetLanguageCode: nextTarget,
      voiceName,
      glossary,
    });
    if (live.isLive) {
      live.reconnectWithConfig({
        targetLanguageCode: nextTarget,
        echoTargetLanguage,
        voiceName,
        glossary,
      });
    } else if (mode !== 'live' && (panelTranslatedText.trim() || panelSourceText.trim())) {
      const nextSrcText = panelTranslatedText.trim() ? panelTranslatedText : panelSourceText;
      const nextTgtText = panelTranslatedText.trim() ? panelSourceText : '';
      setPanelSourceText(nextSrcText);
      setPanelTranslatedText(nextTgtText);
      setPanelDetectedLang(nextSource);
      pushUndoSnapshot(nextSrcText, true);
      if (!nextTgtText && nextSrcText.trim()) {
        void runPanelTranslation(nextSrcText, {
          sourceLangOverride: nextSource,
          targetLangOverride: nextTarget,
          clearPrevious: true,
        });
      }
    }
  };

  const handleChangeVoice = (nextVoice: string) => {
    setVoiceName(nextVoice);
    setActiveConversation((prev) => ({ ...prev, voiceName: nextVoice }));
    persistSettingsIfNeeded({
      sourceLanguageCode,
      targetLanguageCode,
      voiceName: nextVoice,
      glossary,
    });
    if (live.isLive) {
      live.reconnectWithConfig({
        targetLanguageCode,
        echoTargetLanguage,
        voiceName: nextVoice,
        glossary,
      });
    }
  };

  const handleToggleEcho = () => {
    const nextEcho = !echoTargetLanguage;
    setEchoTargetLanguage(nextEcho);
    if (live.isLive) {
      live.reconnectWithConfig({
        targetLanguageCode,
        echoTargetLanguage: nextEcho,
        voiceName,
        glossary,
      });
    }
  };

  const handleChangeGlossary = (nextGlossary: string) => {
    setGlossary(nextGlossary);
    setActiveConversation((prev) => ({ ...prev, glossary: nextGlossary }));
  };

  const handleSelectQuickPair = (source: string, target: string) => {
    stopActiveAudio();
    sourceLangRef.current = source;
    targetLangRef.current = target;
    setSourceLanguageCode(source);
    setTargetLanguageCode(target);
    setActiveConversation((prev) => ({
      ...prev,
      sourceLanguageCode: source,
      targetLanguageCode: target,
    }));
    persistSettingsIfNeeded({
      sourceLanguageCode: source,
      targetLanguageCode: target,
      voiceName,
      glossary,
    });
    if (live.isLive) {
      live.reconnectWithConfig({
        targetLanguageCode: target,
        echoTargetLanguage,
        voiceName,
        glossary,
      });
    } else if (mode !== 'live' && panelSourceText.trim()) {
      void runPanelTranslation(panelSourceText, {
        sourceLangOverride: source,
        targetLangOverride: target,
        clearPrevious: true,
      });
    }
  };

  const handleCommitTitle = async () => {
    const trimmed = titleDraft.trim();
    setIsEditingTitle(false);
    if (!trimmed || trimmed === activeConversation.title) return;
    setActiveConversation((prev) => ({ ...prev, title: trimmed }));
    if (user && isPersisted) {
      try {
        await renameConversationInStore(activeConversation.id, trimmed);
        setConversations((prev) =>
          prev.map((c) => (c.id === activeConversation.id ? { ...c, title: trimmed } : c))
        );
      } catch {
        showNotice('error', 'Could not rename conversation.');
      }
    }
  };

  const handleSaveGuestSession = async () => {
    if (!user || isPersisted || turns.length === 0) return;
    setIsSavingGuestSession(true);
    try {
      const convToSave: ConversationRecord = {
        ...activeConversation,
        ownerId: user.uid,
        sourceLanguageCode,
        targetLanguageCode,
        voiceName,
        glossary,
        turnCount: turns.length,
      };
      await saveEntireConversationBatch(user.uid, convToSave, turns);
      setActiveConversation(convToSave);
      setIsPersisted(true);
      setConversations((prev) => [
        {
          ...convToSave,
          updatedAt: {
            toMillis: () => Date.now(),
            toDate: () => new Date(),
          } as ConversationRecord['updatedAt'],
        },
        ...prev,
      ]);
      showNotice('info', 'Conversation saved to your history.');
    } catch {
      showNotice('error', 'Could not save this conversation to Firestore.');
    } finally {
      setIsSavingGuestSession(false);
    }
  };

  const handleCopyFullTranscript = async () => {
    if (turns.length === 0) return;
    const text = turns
      .map((turn, i) => {
        const header = `[${String(i + 1).padStart(2, '0')}]`;
        const src = `${getLanguageName(turn.sourceLanguageCode)}: ${turn.sourceText}`;
        const tgt = `${getLanguageName(turn.targetLanguageCode)}: ${turn.translatedText}`;
        return `${header}\n${src}\n${tgt}`;
      })
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTranscript(true);
      window.setTimeout(() => setCopiedTranscript(false), 1600);
    } catch {
      showNotice('error', 'Could not access clipboard.');
    }
  };

  const handleExportTxt = () => {
    if (turns.length === 0) return;
    const header = [
      activeConversation.title,
      `Languages: ${getLanguageName(sourceLanguageCode)} -> ${getLanguageName(targetLanguageCode)}`,
      `Turns: ${turns.length}`,
      '---',
    ].join('\n');
    const body = turns
      .map((turn, i) => {
        return [
          `Turn ${i + 1}`,
          `Original (${getLanguageName(turn.sourceLanguageCode)}): ${turn.sourceText}`,
          `Translation (${getLanguageName(turn.targetLanguageCode)}): ${turn.translatedText}`,
        ].join('\n');
      })
      .join('\n\n');
    const blob = new Blob([`${header}\n\n${body}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName =
      activeConversation.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'parla-conversation';
    link.href = url;
    link.download = `${safeName}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setNotice(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        showNotice('error', 'Google sign-in failed. Please try again.');
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    live.stop();
    dictation.cancelRecording();
    try {
      await signOut(auth);
      handleNewConversation();
    } catch {
      showNotice('error', 'Could not sign out.');
    }
  };

  const statusLabel = (() => {
    switch (live.status) {
      case 'connecting':
        return 'Connecting...';
      case 'listening':
        return live.isMuted ? 'Mic muted' : 'Listening';
      case 'translating':
        return 'Speaking translation';
      case 'error':
        return 'Connection error';
      default:
        return 'Ready to translate';
    }
  })();

  const displayedDuration = activeConversation.durationSeconds + live.elapsedSeconds;
  const effectivePanelSourceLang =
    sourceLanguageCode === 'auto' && panelDetectedLang && panelDetectedLang !== 'auto'
      ? panelDetectedLang
      : sourceLanguageCode;
  const isSavedCurrentPanel =
    Boolean(panelSourceText.trim() && panelTranslatedText.trim()) &&
    makePanelSignature(
      panelSourceText,
      panelTranslatedText,
      effectivePanelSourceLang,
      targetLanguageCode
    ) === savedPanelSignature;

  const activeError = live.errorMessage || dictation.errorMessage || (notice?.kind === 'error' ? notice.message : null);
  const bannerMessage = activeError || notice?.message || null;

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[#F8F8F7] text-[#141413]">
      <HistorySidebar
        user={user}
        authReady={authReady}
        conversations={conversations}
        activeConversationId={isPersisted ? activeConversation.id : null}
        isLoadingHistory={isLoadingHistory}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onSelectConversation={handleSelectConversation}
        onNewConversation={handleNewConversation}
        onDeleteConversation={handleDeleteConversation}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        isSigningIn={isSigningIn}
      />

      <main className="flex h-dvh min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Desktop-only slim session header (hidden on mobile to preserve full non-scrolling viewport for translator panels) */}
        <header className="hidden h-12 shrink-0 items-center justify-between gap-4 border-b border-[#E4E4DF] bg-white px-5 sm:flex">
          <div className="flex min-w-0 items-center gap-3">
            {isEditingTitle ? (
              <input
                type="text"
                autoFocus
                maxLength={160}
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => void handleCommitTitle()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleCommitTitle();
                  if (e.key === 'Escape') setIsEditingTitle(false);
                }}
                dir="auto"
                aria-label="Conversation title"
                className="h-8 w-64 max-w-full rounded-lg border border-[#141413] bg-white px-2 text-sm font-medium text-[#141413] focus:outline-none"
              />
            ) : (
              <button
                type="button"
                dir="auto"
                onClick={() => {
                  setTitleDraft(activeConversation.title);
                  setIsEditingTitle(true);
                }}
                className="block max-w-md truncate text-left font-display text-sm font-semibold tracking-tight text-[#141413] hover:text-[#C2410C]"
                title="Click to rename conversation"
              >
                {activeConversation.title}
              </button>
            )}

            {turns.length > 0 && (
              <div className="flex items-center gap-1.5 text-xs text-[#8C8C85] tabular-nums">
                <span>
                  {turns.length} {turns.length === 1 ? 'turn' : 'turns'}
                </span>
                {displayedDuration > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px]">{formatDuration(displayedDuration)}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{isPersisted ? 'Saved' : user ? 'Unsaved' : 'Local'}</span>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {user && !isPersisted && turns.length > 0 && (
              <button
                type="button"
                onClick={() => void handleSaveGuestSession()}
                disabled={isSavingGuestSession}
                className="flex h-8 items-center gap-1.5 rounded-lg bg-[#141413] px-3 text-xs font-medium text-white transition-colors hover:bg-[#2E2E2B] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Save className="h-3.5 w-3.5 shrink-0" />
                <span>{isSavingGuestSession ? 'Saving...' : 'Save to history'}</span>
              </button>
            )}

            {turns.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void handleCopyFullTranscript()}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E4DF] bg-white px-2.5 text-xs font-medium text-[#141413] transition-colors hover:border-[#141413] whitespace-nowrap shrink-0"
                >
                  {copiedTranscript ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                      <span className="text-[#0F766E]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleExportTxt}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E4DF] bg-white px-2.5 text-xs font-medium text-[#141413] transition-colors hover:border-[#141413] whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span>Export</span>
                </button>
              </>
            )}

            {!user && authReady && (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                disabled={isSigningIn}
                className="flex h-8 items-center rounded-lg border border-[#141413] bg-white px-3 text-xs font-medium text-[#141413] transition-colors hover:bg-[#141413] hover:text-white disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isSigningIn ? 'Signing in...' : 'Sign in'}
              </button>
            )}
          </div>
        </header>

        {/* Top Mode Menu Bar + Centered Language Bar */}
        <TranslatorToolbar
          mode={mode}
          onChangeMode={handleChangeMode}
          sourceLanguageCode={sourceLanguageCode}
          targetLanguageCode={targetLanguageCode}
          voiceName={voiceName}
          echoTargetLanguage={echoTargetLanguage}
          glossary={glossary}
          voices={voices}
          onChangeSourceLanguage={handleChangeSourceLanguage}
          onChangeTargetLanguage={handleChangeTargetLanguage}
          onSwapLanguages={handleSwapLanguages}
          onChangeVoice={handleChangeVoice}
          onToggleEcho={handleToggleEcho}
          onChangeGlossary={handleChangeGlossary}
          onOpenHistory={() => setIsMobileSidebarOpen(true)}
        />

        {/* Inline error / notice banner */}
        {bannerMessage && (
          <div className="mx-auto w-full max-w-6xl shrink-0 px-3 pb-1.5 sm:px-5">
            <div
              role={activeError ? 'alert' : 'status'}
              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs sm:text-sm ${
                activeError
                  ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                  : 'border-[#E4E4DF] bg-[#F2F2EF] text-[#141413]'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span className="truncate">{bannerMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (live.errorMessage) live.clearError();
                  if (dictation.errorMessage) dictation.clearError();
                  if (notice) setNotice(null);
                }}
                aria-label="Dismiss message"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded hover:opacity-75"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Active Workspace View */}
        {mode === 'live' ? (
          <>
            <TranscriptStream
              turns={turns}
              liveInputText={live.liveInputText}
              liveOutputText={live.liveOutputText}
              pendingWriteText=""
              sourceLanguageCode={sourceLanguageCode}
              targetLanguageCode={targetLanguageCode}
              isLoadingTurns={isLoadingTurns}
              isLive={live.isLive}
              activeAudioKey={activeAudioKey}
              loadingAudioKey={loadingAudioKey}
              onSpeakText={handleSpeakText}
              onStartLive={handleStartLive}
              onSwitchToWrite={() => handleChangeMode('write')}
              onSelectQuickPair={handleSelectQuickPair}
            />

            <footer className="shrink-0 border-t border-[#E4E4DF] bg-white px-4 py-3 sm:px-6">
              <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#141413] whitespace-nowrap">
                      {statusLabel}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-[#666661] tabular-nums">
                      <span className="font-mono">{formatDuration(live.elapsedSeconds)}</span>
                      <span className="hidden sm:inline" aria-hidden="true">
                        ·
                      </span>
                      <span className="hidden truncate sm:inline">
                        {voiceName === 'mirror' ? 'Mirroring voice' : voiceName}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="hidden sm:flex">
                  <WaveformBar
                    isActive={live.isLive}
                    isMuted={live.isMuted}
                    isSpeakingOutput={live.isSpeakingOutput}
                    getInputAnalyser={live.getInputAnalyser}
                    getOutputAnalyser={live.getOutputAnalyser}
                  />
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {live.isLive && (
                    <button
                      type="button"
                      onClick={live.toggleMute}
                      aria-pressed={live.isMuted}
                      aria-label={live.isMuted ? 'Unmute microphone' : 'Mute microphone'}
                      className={`flex h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors whitespace-nowrap shrink-0 sm:h-11 sm:px-3.5 ${
                        live.isMuted
                          ? 'border-[#141413] bg-[#F2F2EF] text-[#141413]'
                          : 'border-[#E4E4DF] bg-white text-[#141413] hover:border-[#141413]'
                      }`}
                    >
                      {live.isMuted ? (
                        <>
                          <MicOff className="h-4 w-4 shrink-0" />
                          <span className="hidden sm:inline">Unmute</span>
                        </>
                      ) : (
                        <>
                          <Mic className="h-4 w-4 shrink-0" />
                          <span className="hidden sm:inline">Mute</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={live.isLive ? live.stop : handleStartLive}
                    className={`flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 sm:h-11 sm:px-5 ${
                      live.isLive
                        ? 'bg-[#C2410C] hover:bg-[#9A3412]'
                        : 'bg-[#141413] hover:bg-[#2E2E2B]'
                    }`}
                  >
                    {live.isLive ? (
                      <>
                        <Square className="h-3.5 w-3.5 shrink-0 fill-current" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Mic className="h-4 w-4 shrink-0" />
                        <span>Start live</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </footer>
          </>
        ) : (
          <DualPanelTranslator
            mode={mode}
            sourceText={panelSourceText}
            translatedText={panelTranslatedText}
            sourceLanguageCode={sourceLanguageCode}
            detectedLanguageCode={panelDetectedLang}
            targetLanguageCode={targetLanguageCode}
            isTranslating={isTranslatingText}
            canUndo={undoState.index > 0}
            canRedo={undoState.index < undoState.items.length - 1}
            isSavedCurrent={isSavedCurrentPanel}
            isSavingCurrent={isSavingPanel}
            isRecording={dictation.isRecording}
            isTranscribing={dictation.isTranscribing}
            recordingSeconds={dictation.recordingSeconds}
            activeAudioKey={activeAudioKey}
            loadingAudioKey={loadingAudioKey}
            onChangeSourceText={handleChangePanelSource}
            onClear={handleClearPanel}
            onUndo={handleUndoPanel}
            onRedo={handleRedoPanel}
            onSubmitNow={() => void runPanelTranslation(panelSourceText, { autoSave: true })}
            onSaveTurn={() => void handleSaveCurrentPanel()}
            onToggleVoiceRecord={() => void handleToggleVoiceRecord()}
            onSpeakText={handleSpeakText}
          />
        )}
      </main>
    </div>
  );
}
