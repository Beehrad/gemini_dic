import { useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Loader2,
  Mic,
  Redo2,
  Square,
  Undo2,
  Volume2,
  X,
} from 'lucide-react';
import { formatDuration, getLanguageName, getTextDirection } from '../lib/languages';

interface DualPanelTranslatorProps {
  mode: 'write' | 'voice-input';
  sourceText: string;
  translatedText: string;
  sourceLanguageCode: string;
  detectedLanguageCode: string;
  targetLanguageCode: string;
  isTranslating: boolean;
  canUndo: boolean;
  canRedo: boolean;
  isSavedCurrent: boolean;
  isSavingCurrent: boolean;
  isRecording: boolean;
  isTranscribing: boolean;
  recordingSeconds: number;
  activeAudioKey: string | null;
  loadingAudioKey: string | null;
  onChangeSourceText: (next: string) => void;
  onClear: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSubmitNow: () => void;
  onSaveTurn: () => void;
  onToggleVoiceRecord: () => void;
  onSpeakText: (key: string, text: string, languageCode: string) => void;
}

export function DualPanelTranslator({
  mode,
  sourceText,
  translatedText,
  sourceLanguageCode,
  detectedLanguageCode,
  targetLanguageCode,
  isTranslating,
  canUndo,
  canRedo,
  isSavedCurrent,
  isSavingCurrent,
  isRecording,
  isTranscribing,
  recordingSeconds,
  activeAudioKey,
  loadingAudioKey,
  onChangeSourceText,
  onClear,
  onUndo,
  onRedo,
  onSubmitNow,
  onSaveTurn,
  onToggleVoiceRecord,
  onSpeakText,
}: DualPanelTranslatorProps) {
  const [copiedSide, setCopiedSide] = useState<'src' | 'tgt' | null>(null);

  const effectiveSourceLang =
    sourceLanguageCode === 'auto' && detectedLanguageCode && detectedLanguageCode !== 'auto'
      ? detectedLanguageCode
      : sourceLanguageCode;

  const sourceDir = getTextDirection(sourceText, effectiveSourceLang);
  const targetDir = getTextDirection(translatedText, targetLanguageCode);

  const srcAudioKey = 'panel:src';
  const tgtAudioKey = 'panel:tgt';
  const isPlayingSrc = activeAudioKey === srcAudioKey;
  const isLoadingSrc = loadingAudioKey === srcAudioKey;
  const isPlayingTgt = activeAudioKey === tgtAudioKey;
  const isLoadingTgt = loadingAudioKey === tgtAudioKey;

  const handleCopy = async (side: 'src' | 'tgt', text: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSide(side);
      window.setTimeout(() => setCopiedSide((prev) => (prev === side ? null : prev)), 1400);
    } catch {
      // Clipboard may be restricted in some environments.
    }
  };

  const placeholderText =
    mode === 'voice-input'
      ? isRecording
        ? 'Listening... speak now'
        : isTranscribing
          ? 'Finishing...'
          : `Tap Speak to dictate in ${getLanguageName(sourceLanguageCode)} or type here`
      : sourceLanguageCode === 'auto'
        ? 'Type or paste text to translate'
        : `Type in ${getLanguageName(sourceLanguageCode)}`;

  const showDetectedBadge =
    sourceLanguageCode === 'auto' &&
    detectedLanguageCode &&
    detectedLanguageCode !== 'auto' &&
    Boolean(sourceText.trim());

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-2.5 overflow-hidden px-3 pb-3 pt-1 sm:px-5 sm:pb-5 sm:pt-1.5 md:grid md:grid-cols-2 md:gap-3">
      {/* Source Panel */}
      <section
        aria-label="Source text"
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#E4E4DF] bg-white transition-colors focus-within:border-[#C8C8C0]"
      >
        {sourceText.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            aria-label="Clear text"
            title="Clear text"
            className={`absolute top-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-lg text-[#666661] transition-colors hover:bg-[#F2F2EF] hover:text-[#141413] ${
              sourceDir === 'rtl' ? 'left-2.5' : 'right-2.5'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        )}

        <textarea
          value={sourceText}
          onChange={(e) => onChangeSourceText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || (!e.shiftKey && mode === 'write'))) {
              e.preventDefault();
              onSubmitNow();
            }
          }}
          maxLength={4000}
          dir={sourceDir}
          lang={effectiveSourceLang !== 'auto' ? effectiveSourceLang : undefined}
          placeholder={placeholderText}
          aria-label="Text to translate"
          className={`min-h-0 w-full flex-1 resize-none overflow-y-auto bg-transparent px-4 pt-3.5 pb-2 text-[18px] leading-relaxed text-[#141413] placeholder:text-[#8C8C85] focus:outline-none sm:px-5 sm:pt-4 sm:text-[22px] ${
            sourceDir === 'rtl' ? 'pl-11 text-right' : 'pr-11 text-left'
          }`}
        />

        {/* Source panel pinned bottom action bar */}
        <div className="flex shrink-0 items-center justify-between gap-2 px-2.5 pb-2 pt-1 sm:px-4 sm:pb-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="Undo"
              title="Undo"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#52524E] transition-colors hover:bg-[#F2F2EF] hover:text-[#141413] disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="Redo"
              title="Redo"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#52524E] transition-colors hover:bg-[#F2F2EF] hover:text-[#141413] disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <Redo2 className="h-4 w-4" />
            </button>
            {showDetectedBadge && (
              <span className="ml-1 hidden truncate text-xs text-[#8C8C85] sm:inline">
                {getLanguageName(detectedLanguageCode)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {mode === 'voice-input' && (
              <button
                type="button"
                onClick={onToggleVoiceRecord}
                disabled={isTranscribing}
                aria-label={isRecording ? 'Stop recording and translate' : 'Start voice input'}
                className={`flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-70 ${
                  isRecording
                    ? 'bg-[#C2410C] hover:bg-[#9A3412]'
                    : 'bg-[#141413] hover:bg-[#2E2E2B]'
                }`}
              >
                {isTranscribing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    <span>Transcribing</span>
                  </>
                ) : isRecording ? (
                  <>
                    <Square className="h-3 w-3 shrink-0 fill-current" />
                    <span className="font-mono tabular-nums">{formatDuration(recordingSeconds)}</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5 shrink-0" />
                    <span>Speak</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => onSpeakText(srcAudioKey, sourceText, effectiveSourceLang)}
              disabled={!sourceText.trim() || isLoadingSrc}
              aria-label={isPlayingSrc ? 'Stop reading source text' : 'Listen to source text'}
              title={isPlayingSrc ? 'Stop' : 'Listen'}
              className={`flex h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-30 ${
                isPlayingSrc
                  ? 'bg-[#FDECE5] text-[#9A3412]'
                  : 'text-[#52524E] hover:bg-[#F2F2EF] hover:text-[#141413]'
              }`}
            >
              {isLoadingSrc ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              ) : isPlayingSrc ? (
                <Square className="h-3 w-3 shrink-0 fill-current" />
              ) : (
                <Volume2 className="h-4 w-4 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {isLoadingSrc ? 'Loading' : isPlayingSrc ? 'Stop' : 'Listen'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopy('src', sourceText)}
              disabled={!sourceText.trim()}
              aria-label="Copy source text"
              title="Copy source text"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#52524E] transition-colors hover:bg-[#F2F2EF] hover:text-[#141413] disabled:opacity-30 disabled:hover:bg-transparent"
            >
              {copiedSide === 'src' ? (
                <Check className="h-4 w-4 text-[#0F766E]" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Target Panel */}
      <section
        aria-label="Translated text"
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#E4E4DF] bg-white"
      >
        <div
          dir={targetDir}
          lang={targetLanguageCode}
          className={`min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap px-4 pt-3.5 pb-2 text-[18px] leading-relaxed sm:px-5 sm:pt-4 sm:text-[22px] ${
            targetDir === 'rtl' ? 'text-right' : 'text-left'
          } ${translatedText ? 'text-[#141413]' : 'text-[#8C8C85]'}`}
        >
          {translatedText ? (
            translatedText
          ) : isTranslating ? (
            <span className="inline-flex items-center gap-2 text-base text-[#8C8C85]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Translating...</span>
            </span>
          ) : (
            <span className="text-base sm:text-lg">
              {getLanguageName(targetLanguageCode)} translation
            </span>
          )}
        </div>

        {/* Target panel pinned bottom action bar */}
        <div className="flex shrink-0 items-center justify-between gap-2 px-2.5 pb-2 pt-1 sm:px-4 sm:pb-3">
          <div className="flex items-center gap-2">
            {translatedText.trim() && (
              <button
                type="button"
                onClick={onSaveTurn}
                disabled={isSavedCurrent || isSavingCurrent || isTranslating}
                aria-label={isSavedCurrent ? 'Saved to history' : 'Save translation to history'}
                title={isSavedCurrent ? 'Saved to history' : 'Save to history'}
                className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isSavedCurrent
                    ? 'text-[#0F766E]'
                    : 'text-[#52524E] hover:bg-[#F2F2EF] hover:text-[#141413]'
                }`}
              >
                {isSavedCurrent ? (
                  <>
                    <Check className="h-3.5 w-3.5 shrink-0" />
                    <span>Saved</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="h-3.5 w-3.5 shrink-0" />
                    <span>{isSavingCurrent ? 'Saving' : 'Save'}</span>
                  </>
                )}
              </button>
            )}
            {isTranslating && translatedText && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#8C8C85]" aria-label="Updating translation" />
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSpeakText(tgtAudioKey, translatedText, targetLanguageCode)}
              disabled={!translatedText.trim() || isLoadingTgt}
              aria-label={isPlayingTgt ? 'Stop reading translation' : 'Listen to translation'}
              title={isPlayingTgt ? 'Stop' : 'Listen'}
              className={`flex h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-30 ${
                isPlayingTgt
                  ? 'bg-[#F0FDFA] text-[#115E59]'
                  : 'text-[#52524E] hover:bg-[#F2F2EF] hover:text-[#141413]'
              }`}
            >
              {isLoadingTgt ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              ) : isPlayingTgt ? (
                <Square className="h-3 w-3 shrink-0 fill-current" />
              ) : (
                <Volume2 className="h-4 w-4 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {isLoadingTgt ? 'Loading' : isPlayingTgt ? 'Stop' : 'Listen'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopy('tgt', translatedText)}
              disabled={!translatedText.trim()}
              aria-label="Copy translation"
              title="Copy translation"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#52524E] transition-colors hover:bg-[#F2F2EF] hover:text-[#141413] disabled:opacity-30 disabled:hover:bg-transparent"
            >
              {copiedSide === 'tgt' ? (
                <Check className="h-4 w-4 text-[#0F766E]" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
