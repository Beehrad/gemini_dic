import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Menu,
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
import { HistorySidebar } from './components/HistorySidebar';
import { TranslatorToolbar } from './components/TranslatorToolbar';
import type { TranslatorMode } from './components/TranslatorToolbar';
import { TranscriptStream } from './components/TranscriptStream';
import { WaveformBar } from './components/WaveformBar';
import { WriteComposer } from './components/WriteComposer';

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

  const [mode, setMode] = useState<TranslatorMode>('voice');
  const [isTranslatingText, setIsTranslatingText] = useState(false);
  const [pendingWriteText, setPendingWriteText] = useState('');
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

  useEffect(() => {
    elapsedRef.current = activeConversation.durationSeconds + live.elapsedSeconds;
  }, [activeConversation.durationSeconds, live.elapsedSeconds]);

  const handleStartLive = useCallback(() => {
    setMode('voice');
    void live.start({
      targetLanguageCode,
      echoTargetLanguage,
      voiceName,
      glossary,
    });
  }, [echoTargetLanguage, glossary, live, targetLanguageCode, voiceName]);

  const handleChangeMode = useCallback(
    (nextMode: TranslatorMode) => {
      if (nextMode === 'write' && live.isLive) {
        live.stop();
      }
      setMode(nextMode);
      live.clearError();
    },
    [live]
  );

  const handleTranslateText = useCallback(
    async (text: string): Promise<boolean> => {
      setIsTranslatingText(true);
      setPendingWriteText(text);
      setNotice(null);
      try {
        const res = await fetch('/api/translate-text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            sourceLanguageCode: sourceLangRef.current,
            targetLanguageCode: targetLangRef.current,
            glossary: glossaryRef.current,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          detectedLanguageCode?: string;
          translatedText?: string;
          error?: string;
        } | null;
        if (!res.ok || !data?.translatedText) {
          showNotice('error', data?.error || 'Could not translate text. Please try again.');
          return false;
        }
        await handleTurnComplete({
          sourceText: text,
          translatedText: data.translatedText,
          sourceLanguageCode: data.detectedLanguageCode || sourceLangRef.current,
        });
        return true;
      } catch {
        showNotice('error', 'Network error while translating text. Please try again.');
        return false;
      } finally {
        setIsTranslatingText(false);
        setPendingWriteText('');
      }
    },
    [handleTurnComplete, showNotice]
  );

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

  const handleSpeakText = useCallback(
    async (key: string, text: string, languageCode: string) => {
      const cleanText = text.trim();
      if (!cleanText) return;

      // Toggle off if the same line is already playing.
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
    setIsEditingTitle(false);
  }, [glossary, live, sourceLanguageCode, stopActiveAudio, targetLanguageCode, user, voiceName]);

  const handleSelectConversation = useCallback(
    async (conv: ConversationRecord) => {
      if (!user) return;
      stopActiveAudio();
      live.stop();
      live.clearError();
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
      } catch {
        showNotice('error', 'Could not load turns for this conversation.');
        setTurns([]);
      } finally {
        setIsLoadingTurns(false);
      }
    },
    [live, showNotice, stopActiveAudio, user]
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
    [activeConversation.id, handleNewConversation, live, showNotice, user]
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
    setSourceLanguageCode(code);
    setActiveConversation((prev) => ({ ...prev, sourceLanguageCode: code }));
    persistSettingsIfNeeded({
      sourceLanguageCode: code,
      targetLanguageCode,
      voiceName,
      glossary,
    });
  };

  const handleChangeTargetLanguage = (code: string) => {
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
    }
  };

  const handleSwapLanguages = () => {
    if (sourceLanguageCode === 'auto') return;
    const nextSource = targetLanguageCode;
    const nextTarget = sourceLanguageCode;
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
    const safeName = activeConversation.title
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

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F8F8F7] text-[#141413]">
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

      <main className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#E4E4DF] bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              aria-label="Open conversation history"
              className="flex h-9 w-9 shrink-0 items-center justify-center text-[#666661] hover:bg-[#F2F2EF] hover:text-[#141413] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="min-w-0">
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
                  className="h-8 w-56 max-w-full border border-[#141413] bg-white px-2 text-sm font-medium text-[#141413] focus:outline-none sm:w-72"
                />
              ) : (
                <button
                  type="button"
                  dir="auto"
                  onClick={() => {
                    setTitleDraft(activeConversation.title);
                    setIsEditingTitle(true);
                  }}
                  className="block max-w-[200px] truncate text-left font-display text-base font-semibold tracking-tight text-[#141413] hover:text-[#C2410C] sm:max-w-md"
                  title="Click to rename conversation"
                >
                  {activeConversation.title}
                </button>
              )}
              {turns.length > 0 && (
                <div className="hidden items-center gap-1.5 text-xs text-[#8C8C85] tabular-nums sm:flex">
                  <span>
                    {turns.length} {turns.length === 1 ? 'turn' : 'turns'}
                  </span>
                  {displayedDuration > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px]">
                        {formatDuration(displayedDuration)}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{isPersisted ? 'Saved' : user ? 'Unsaved' : 'Local session'}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {user && !isPersisted && turns.length > 0 && (
              <button
                type="button"
                onClick={() => void handleSaveGuestSession()}
                disabled={isSavingGuestSession}
                className="flex h-9 items-center gap-1.5 bg-[#141413] px-3 text-xs font-medium text-white transition-colors hover:bg-[#2E2E2B] disabled:opacity-60 whitespace-nowrap shrink-0"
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
                  className="flex h-9 items-center gap-1.5 border border-[#E4E4DF] bg-white px-3 text-xs font-medium text-[#141413] transition-colors hover:border-[#141413] whitespace-nowrap shrink-0"
                >
                  {copiedTranscript ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                      <span className="text-[#0F766E]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                      <span className="hidden sm:inline">Copy</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleExportTxt}
                  className="flex h-9 items-center gap-1.5 border border-[#E4E4DF] bg-white px-3 text-xs font-medium text-[#141413] transition-colors hover:border-[#141413] whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">Export</span>
                </button>
              </>
            )}

            {!user && authReady && (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                disabled={isSigningIn}
                className="hidden h-9 items-center border border-[#141413] bg-white px-3.5 text-xs font-medium text-[#141413] transition-colors hover:bg-[#141413] hover:text-white disabled:opacity-60 sm:flex whitespace-nowrap shrink-0"
              >
                {isSigningIn ? 'Signing in...' : 'Sign in'}
              </button>
            )}
          </div>
        </header>

        {/* Language, mode, voice & glossary toolbar */}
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
        />

        {/* Inline error / notice banner */}
        {(live.errorMessage || notice) && (
          <div
            role={live.errorMessage || notice?.kind === 'error' ? 'alert' : 'status'}
            className={`flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2.5 text-sm sm:px-6 ${
              live.errorMessage || notice?.kind === 'error'
                ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                : 'border-[#E4E4DF] bg-[#F2F2EF] text-[#141413]'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span className="truncate">{live.errorMessage || notice?.message}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (live.errorMessage) live.clearError();
                if (notice) setNotice(null);
              }}
              aria-label="Dismiss message"
              className="flex h-7 w-7 shrink-0 items-center justify-center hover:opacity-75"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Bilingual live & written transcript stream */}
        <TranscriptStream
          turns={turns}
          liveInputText={live.liveInputText}
          liveOutputText={live.liveOutputText}
          pendingWriteText={pendingWriteText}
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

        {mode === 'write' ? (
          <WriteComposer
            sourceLanguageCode={sourceLanguageCode}
            targetLanguageCode={targetLanguageCode}
            isTranslating={isTranslatingText}
            onTranslate={handleTranslateText}
          />
        ) : (
          /* Live audio control dock */
          <footer className="shrink-0 border-t border-[#E4E4DF] bg-white px-4 py-3 sm:px-6">
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
              {/* Left: Status & elapsed time */}
              <div className="flex min-w-0 items-center gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#141413] whitespace-nowrap">
                    {statusLabel}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-[#666661] tabular-nums">
                    <span className="font-mono">
                      {formatDuration(live.elapsedSeconds)}
                    </span>
                    <span className="hidden sm:inline" aria-hidden="true">·</span>
                    <span className="hidden truncate sm:inline">
                      {voiceName === 'mirror' ? 'Mirroring voice' : voiceName}
                    </span>
                  </div>
                </div>
              </div>

              {/* Center: Real-time amplitude visualizer */}
              <div className="hidden sm:flex">
                <WaveformBar
                  isActive={live.isLive}
                  isMuted={live.isMuted}
                  isSpeakingOutput={live.isSpeakingOutput}
                  getInputAnalyser={live.getInputAnalyser}
                  getOutputAnalyser={live.getOutputAnalyser}
                />
              </div>

              {/* Right: Mute + Start/Stop controls */}
              <div className="flex shrink-0 items-center gap-2">
                {live.isLive && (
                  <button
                    type="button"
                    onClick={live.toggleMute}
                    aria-pressed={live.isMuted}
                    aria-label={live.isMuted ? 'Unmute microphone' : 'Mute microphone'}
                    className={`flex h-11 items-center gap-2 border px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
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
                  className={`flex h-11 items-center gap-2 px-5 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 ${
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
        )}
      </main>
    </div>
  );
}
