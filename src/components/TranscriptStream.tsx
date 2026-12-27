import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Keyboard, Loader2, Mic, Square, Volume2 } from 'lucide-react';
import type { TurnRecord } from '../types';
import { getLanguageName, getTextDirection, isRtlLanguage, QUICK_PAIRS } from '../lib/languages';

interface TranscriptStreamProps {
  turns: TurnRecord[];
  liveInputText: string;
  liveOutputText: string;
  pendingWriteText: string;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  isLoadingTurns: boolean;
  isLive: boolean;
  activeAudioKey: string | null;
  loadingAudioKey: string | null;
  onSpeakText: (key: string, text: string, languageCode: string) => void;
  onStartLive: () => void;
  onSwitchToWrite: () => void;
  onSelectQuickPair: (source: string, target: string) => void;
}

function formatTurnTime(turn: TurnRecord): string {
  const date = turn.createdAt?.toDate?.() ?? (turn.localTimestamp ? new Date(turn.localTimestamp) : null);
  if (!date || Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function TranscriptStream({
  turns,
  liveInputText,
  liveOutputText,
  pendingWriteText,
  sourceLanguageCode,
  targetLanguageCode,
  isLoadingTurns,
  isLive,
  activeAudioKey,
  loadingAudioKey,
  onSpeakText,
  onStartLive,
  onSwitchToWrite,
  onSelectQuickPair,
}: TranscriptStreamProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const hasStreaming = Boolean(liveInputText.trim() || liveOutputText.trim() || pendingWriteText.trim());

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns.length, liveInputText, liveOutputText, pendingWriteText]);

  const handleCopyTurn = async (turn: TurnRecord) => {
    const text = [
      turn.sourceText ? `${getLanguageName(turn.sourceLanguageCode)}: ${turn.sourceText}` : '',
      turn.translatedText ? `${getLanguageName(turn.targetLanguageCode)}: ${turn.translatedText}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(turn.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === turn.id ? null : prev)), 1500);
    } catch {
      // Clipboard may be restricted in some environments.
    }
  };

  if (isLoadingTurns) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto max-w-5xl space-y-6">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="grid grid-cols-1 gap-4 border-b border-[#EEEEEA] pb-6 md:grid-cols-2"
            >
              <div className="h-12 animate-pulse bg-[#EAEAE5]" />
              <div className="h-12 animate-pulse bg-[#EAEAE5]" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (turns.length === 0 && !hasStreaming) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-5 py-6 sm:px-6 sm:py-12">
        <div className="w-full max-w-2xl">
          {/* Minimalist acoustic bars illustration */}
          <svg
            width="64"
            height="28"
            viewBox="0 0 64 28"
            fill="none"
            aria-hidden="true"
            className="mb-6 text-[#141413]"
          >
            <rect x="2" y="10" width="3" height="8" rx="1.5" fill="currentColor" opacity="0.28" />
            <rect x="10" y="6" width="3" height="16" rx="1.5" fill="currentColor" opacity="0.5" />
            <rect x="18" y="2" width="3" height="24" rx="1.5" fill="#C2410C" />
            <rect x="26" y="7" width="3" height="14" rx="1.5" fill="currentColor" opacity="0.7" />
            <rect x="34" y="11" width="3" height="6" rx="1.5" fill="currentColor" opacity="0.3" />
            <rect x="42" y="5" width="3" height="18" rx="1.5" fill="#0F766E" />
            <rect x="50" y="9" width="3" height="10" rx="1.5" fill="currentColor" opacity="0.5" />
            <rect x="58" y="12" width="3" height="4" rx="1.5" fill="currentColor" opacity="0.25" />
          </svg>

          <h1
            className="font-display text-2xl font-semibold tracking-tight text-[#141413] sm:text-4xl"
            style={{ textWrap: 'balance' }}
          >
            {isLive
              ? 'Listening for speech...'
              : 'Real-time voice translation, saved together.'}
          </h1>

          <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#666661] sm:mt-4 sm:text-base">
            {isLive
              ? `Speak naturally in any language. Live transcripts and translated audio into ${getLanguageName(targetLanguageCode)} will appear here.`
              : `Speak naturally for instant translated audio into ${getLanguageName(targetLanguageCode)} with side-by-side transcripts saved to your history.`}
          </p>

          {!isLive && (
            <div className="mt-6 flex flex-wrap items-center gap-3 sm:mt-8">
              <button
                type="button"
                onClick={onStartLive}
                className="flex h-11 items-center gap-2 rounded-lg bg-[#141413] px-5 text-sm font-medium text-white transition-colors hover:bg-[#2E2E2B] whitespace-nowrap shrink-0"
              >
                <Mic className="h-4 w-4 shrink-0" />
                <span>Start live translate</span>
              </button>
              <button
                type="button"
                onClick={onSwitchToWrite}
                className="flex h-11 items-center gap-2 rounded-lg border border-[#141413] bg-white px-5 text-sm font-medium text-[#141413] transition-colors hover:bg-[#F2F2EF] whitespace-nowrap shrink-0"
              >
                <Keyboard className="h-4 w-4 shrink-0" />
                <span>Write text</span>
              </button>
            </div>
          )}

          {!isLive && (
            <div className="mt-7 border-t border-[#E4E4DF] pt-5 sm:mt-10 sm:pt-6">
              <div className="text-xs font-medium text-[#8C8C85]">Quick language pairs</div>
              <div className="mt-2.5 flex flex-wrap gap-2 sm:mt-3">
                {QUICK_PAIRS.map((pair) => {
                  const selected =
                    sourceLanguageCode === pair.source && targetLanguageCode === pair.target;
                  return (
                    <button
                      key={pair.label}
                      type="button"
                      onClick={() => onSelectQuickPair(pair.source, pair.target)}
                      className={`h-9 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:px-3.5 sm:text-sm ${
                        selected
                          ? 'border-[#141413] bg-[#141413] text-white'
                          : 'border-[#E4E4DF] bg-white text-[#141413] hover:border-[#141413]'
                      }`}
                    >
                      {pair.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        {/* Column headers */}
        <div className="hidden grid-cols-2 gap-8 border-b border-[#E4E4DF] pb-3 text-xs font-medium text-[#8C8C85] md:grid">
          <span className={isRtlLanguage(sourceLanguageCode) ? 'text-right' : 'text-left'}>
            Original · {getLanguageName(sourceLanguageCode)}
          </span>
          <span className={isRtlLanguage(targetLanguageCode) ? 'text-right' : 'text-left'}>
            Translation · {getLanguageName(targetLanguageCode)}
          </span>
        </div>

        {/* Saved turns */}
        <div>
          {turns.map((turn, idx) => {
            const timeLabel = formatTurnTime(turn);
            const isCopied = copiedId === turn.id;
            const sourceDir = getTextDirection(turn.sourceText, turn.sourceLanguageCode);
            const targetDir = getTextDirection(turn.translatedText, turn.targetLanguageCode);
            return (
              <article
                key={turn.id}
                className="group border-b border-[#EEEEEA] py-5"
              >
                <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[#8C8C85]">
                  <div className="flex items-center gap-2 font-mono tabular-nums">
                    <span>{String(idx + 1).padStart(2, '0')}</span>
                    {timeLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{timeLabel}</span>
                      </>
                    )}
                    <span className="md:hidden" aria-hidden="true">·</span>
                    <span className="font-sans md:hidden">
                      {getLanguageName(turn.sourceLanguageCode)} → {getLanguageName(turn.targetLanguageCode)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyTurn(turn)}
                    aria-label="Copy translation turn"
                    className="flex items-center gap-1 text-xs font-medium text-[#666661] opacity-0 transition-opacity hover:text-[#141413] focus-visible:opacity-100 group-hover:opacity-100 whitespace-nowrap"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                        <span className="text-[#0F766E]">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-8">
                  <div className="flex flex-col">
                    <p
                      dir={sourceDir}
                      lang={turn.sourceLanguageCode !== 'auto' ? turn.sourceLanguageCode : undefined}
                      className={`whitespace-pre-wrap text-[15px] leading-relaxed text-[#42423E] ${
                        sourceDir === 'rtl' ? 'text-right' : 'text-left'
                      }`}
                    >
                      {turn.sourceText || <span className="text-[#8C8C85]">(No source transcript)</span>}
                    </p>
                    {turn.sourceText && (() => {
                      const audioKey = `${turn.id}:src`;
                      const isPlaying = activeAudioKey === audioKey;
                      const isLoading = loadingAudioKey === audioKey;
                      return (
                        <div className={`mt-2 flex ${sourceDir === 'rtl' ? 'justify-end' : 'justify-start'}`}>
                          <button
                            type="button"
                            onClick={() => onSpeakText(audioKey, turn.sourceText, turn.sourceLanguageCode)}
                            disabled={isLoading}
                            aria-label={isPlaying ? 'Stop reading original text' : 'Listen to original text'}
                            className={`flex h-7 items-center gap-1.5 border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                              isPlaying
                                ? 'border-[#C2410C] bg-[#FDECE5] text-[#9A3412]'
                                : 'border-[#E4E4DF] bg-white text-[#666661] hover:border-[#141413] hover:text-[#141413]'
                            }`}
                          >
                            {isLoading ? (
                              <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                            ) : isPlaying ? (
                              <Square className="h-2.5 w-2.5 shrink-0 fill-current" />
                            ) : (
                              <Volume2 className="h-3 w-3 shrink-0" />
                            )}
                            <span>{isLoading ? 'Loading' : isPlaying ? 'Stop' : 'Listen'}</span>
                          </button>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="flex flex-col">
                    <p
                      dir={targetDir}
                      lang={turn.targetLanguageCode}
                      className={`whitespace-pre-wrap text-[15px] font-medium leading-relaxed text-[#141413] ${
                        targetDir === 'rtl' ? 'text-right' : 'text-left'
                      }`}
                    >
                      {turn.translatedText || <span className="font-normal text-[#8C8C85]">(Awaiting translation)</span>}
                    </p>
                    {turn.translatedText && (() => {
                      const audioKey = `${turn.id}:tgt`;
                      const isPlaying = activeAudioKey === audioKey;
                      const isLoading = loadingAudioKey === audioKey;
                      return (
                        <div className={`mt-2 flex ${targetDir === 'rtl' ? 'justify-end' : 'justify-start'}`}>
                          <button
                            type="button"
                            onClick={() => onSpeakText(audioKey, turn.translatedText, turn.targetLanguageCode)}
                            disabled={isLoading}
                            aria-label={isPlaying ? 'Stop reading translation' : 'Listen to translation'}
                            className={`flex h-7 items-center gap-1.5 border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                              isPlaying
                                ? 'border-[#0F766E] bg-[#F0FDFA] text-[#115E59]'
                                : 'border-[#E4E4DF] bg-white text-[#666661] hover:border-[#141413] hover:text-[#141413]'
                            }`}
                          >
                            {isLoading ? (
                              <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                            ) : isPlaying ? (
                              <Square className="h-2.5 w-2.5 shrink-0 fill-current" />
                            ) : (
                              <Volume2 className="h-3 w-3 shrink-0" />
                            )}
                            <span>{isLoading ? 'Loading' : isPlaying ? 'Stop' : 'Listen'}</span>
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </article>
            );
          })}

          {/* In-progress live or written turn */}
          {hasStreaming && (() => {
            const activeSourceText = pendingWriteText || liveInputText;
            const streamSourceDir = getTextDirection(activeSourceText, sourceLanguageCode);
            const streamTargetDir = getTextDirection(liveOutputText, targetLanguageCode);
            return (
              <article className="border-b border-[#E4E4DF] bg-white/80 py-5">
                <div className="mb-2 flex items-center gap-2 text-xs font-medium text-[#C2410C]">
                  <span>{pendingWriteText ? 'Translating text' : 'Translating live'}</span>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-8">
                  <p
                    dir={streamSourceDir}
                    lang={sourceLanguageCode !== 'auto' ? sourceLanguageCode : undefined}
                    className={`whitespace-pre-wrap text-[15px] leading-relaxed text-[#42423E] ${
                      streamSourceDir === 'rtl' ? 'text-right' : 'text-left'
                    }`}
                  >
                    {activeSourceText || <span className="text-[#8C8C85]">Listening...</span>}
                  </p>
                  <p
                    dir={streamTargetDir}
                    lang={targetLanguageCode}
                    className={`whitespace-pre-wrap text-[15px] font-medium leading-relaxed text-[#141413] ${
                      streamTargetDir === 'rtl' ? 'text-right' : 'text-left'
                    }`}
                  >
                    {pendingWriteText ? (
                      <span className="font-normal text-[#8C8C85]">Translating...</span>
                    ) : (
                      liveOutputText || <span className="font-normal text-[#8C8C85]">Translating...</span>
                    )}
                  </p>
                </div>
              </article>
            );
          })()}
        </div>

        <div ref={bottomRef} className="h-6" />
      </div>
    </div>
  );
}
