import { useState } from 'react';
import { ArrowLeftRight, BookOpen, Keyboard, Mic, Volume2, X } from 'lucide-react';
import { AUTO_LANGUAGE, LANGUAGES } from '../lib/languages';
import type { VoicePreset } from '../lib/languages';

export type TranslatorMode = 'voice' | 'write';

interface TranslatorToolbarProps {
  mode: TranslatorMode;
  onChangeMode: (mode: TranslatorMode) => void;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  voiceName: string;
  echoTargetLanguage: boolean;
  glossary: string;
  voices: VoicePreset[];
  onChangeSourceLanguage: (code: string) => void;
  onChangeTargetLanguage: (code: string) => void;
  onSwapLanguages: () => void;
  onChangeVoice: (voiceName: string) => void;
  onToggleEcho: () => void;
  onChangeGlossary: (glossary: string) => void;
}

export function TranslatorToolbar({
  mode,
  onChangeMode,
  sourceLanguageCode,
  targetLanguageCode,
  voiceName,
  echoTargetLanguage,
  glossary,
  voices,
  onChangeSourceLanguage,
  onChangeTargetLanguage,
  onSwapLanguages,
  onChangeVoice,
  onToggleEcho,
  onChangeGlossary,
}: TranslatorToolbarProps) {
  const [glossaryOpen, setGlossaryOpen] = useState(false);

  return (
    <div className="shrink-0 border-b border-[#E4E4DF] bg-white px-4 py-3 sm:px-6">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
        {/* Language pair selectors */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <label
              htmlFor="source-lang-select"
              className="hidden text-xs font-medium text-[#666661] sm:inline whitespace-nowrap"
            >
              From
            </label>
            <select
              id="source-lang-select"
              value={sourceLanguageCode}
              onChange={(e) => onChangeSourceLanguage(e.target.value)}
              className="h-9 min-w-[132px] border border-[#E4E4DF] bg-[#F8F8F7] px-2.5 text-sm font-medium text-[#141413] transition-colors hover:border-[#C8C8C0] focus:border-[#141413] focus:outline-none"
            >
              <option value={AUTO_LANGUAGE.code}>{AUTO_LANGUAGE.name}</option>
              {LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={onSwapLanguages}
            disabled={sourceLanguageCode === 'auto'}
            title={
              sourceLanguageCode === 'auto'
                ? 'Select a source language to swap'
                : 'Swap source and target languages'
            }
            aria-label="Swap languages"
            className="flex h-9 w-9 shrink-0 items-center justify-center border border-[#E4E4DF] bg-white text-[#666661] transition-colors hover:border-[#141413] hover:text-[#141413] disabled:opacity-40 disabled:hover:border-[#E4E4DF] disabled:hover:text-[#666661]"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
          </button>

          <div className="flex items-center gap-2">
            <label
              htmlFor="target-lang-select"
              className="hidden text-xs font-medium text-[#666661] sm:inline whitespace-nowrap"
            >
              To
            </label>
            <select
              id="target-lang-select"
              value={targetLanguageCode}
              onChange={(e) => onChangeTargetLanguage(e.target.value)}
              className="h-9 min-w-[140px] border border-[#141413] bg-white px-2.5 text-sm font-medium text-[#141413] transition-colors hover:bg-[#F8F8F7] focus:border-[#C2410C] focus:outline-none"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Mode switch, voice, echo, and glossary controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Translation mode"
            className="flex items-center border border-[#E4E4DF] bg-[#F2F2EF] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'voice'}
              onClick={() => onChangeMode('voice')}
              className={`flex h-8 items-center gap-1.5 px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'voice'
                  ? 'bg-white text-[#141413]'
                  : 'text-[#666661] hover:text-[#141413]'
              }`}
            >
              <Mic className="h-3.5 w-3.5 shrink-0" />
              <span>Voice</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'write'}
              onClick={() => onChangeMode('write')}
              className={`flex h-8 items-center gap-1.5 px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'write'
                  ? 'bg-white text-[#141413]'
                  : 'text-[#666661] hover:text-[#141413]'
              }`}
            >
              <Keyboard className="h-3.5 w-3.5 shrink-0" />
              <span>Write</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 border border-[#E4E4DF] bg-[#F8F8F7] px-2.5">
            <Volume2 className="h-3.5 w-3.5 shrink-0 text-[#666661]" />
            <label htmlFor="voice-select" className="sr-only">
              Output voice
            </label>
            <select
              id="voice-select"
              value={voiceName}
              onChange={(e) => onChangeVoice(e.target.value)}
              className="h-9 max-w-[156px] bg-transparent pr-1 text-sm font-medium text-[#141413] focus:outline-none"
            >
              <option value="mirror">Mirror speaker</option>
              {voices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.display_name}
                </option>
              ))}
            </select>
          </div>

          {mode === 'voice' && (
            <button
              type="button"
              onClick={onToggleEcho}
              aria-pressed={echoTargetLanguage}
              className={`h-9 px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                echoTargetLanguage
                  ? 'border-[#141413] bg-[#141413] text-white'
                  : 'border-[#E4E4DF] bg-white text-[#666661] hover:border-[#141413] hover:text-[#141413]'
              }`}
            >
              Echo target
            </button>
          )}

          <button
            type="button"
            onClick={() => setGlossaryOpen((prev) => !prev)}
            aria-expanded={glossaryOpen}
            className={`flex h-9 items-center gap-1.5 border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              glossaryOpen || glossary.trim()
                ? 'border-[#141413] bg-[#F2F2EF] text-[#141413]'
                : 'border-[#E4E4DF] bg-white text-[#666661] hover:border-[#141413] hover:text-[#141413]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" />
            <span>Glossary</span>
          </button>
        </div>
      </div>

      {/* Expandable glossary panel */}
      {glossaryOpen && (
        <div className="mx-auto mt-3 max-w-5xl border-t border-[#EEEEEA] pt-3">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1">
              <label
                htmlFor="glossary-input"
                className="block text-xs font-medium text-[#141413]"
              >
                Translation glossary
              </label>
              <p className="mt-0.5 text-xs text-[#666661]">
                List names, product terms, or preferred translations (comma-separated) for consistent output.
              </p>
              <input
                id="glossary-input"
                type="text"
                maxLength={400}
                value={glossary}
                onChange={(e) => onChangeGlossary(e.target.value)}
                placeholder="e.g. Parla = Parla, onboarding = incorporación"
                className="mt-2 h-9 w-full border border-[#E4E4DF] bg-[#F8F8F7] px-3 text-sm text-[#141413] placeholder:text-[#8C8C85] focus:border-[#141413] focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setGlossaryOpen(false)}
              className="mt-5 flex h-8 w-8 shrink-0 items-center justify-center text-[#666661] hover:bg-[#F2F2EF] hover:text-[#141413]"
              aria-label="Close glossary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
