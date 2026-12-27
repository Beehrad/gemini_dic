import { useState } from 'react';
import {
  ArrowLeftRight,
  AudioLines,
  BookOpen,
  Languages,
  Mic,
  PanelLeft,
  SlidersHorizontal,
  Volume2,
  X,
} from 'lucide-react';
import { AUTO_LANGUAGE, LANGUAGES } from '../lib/languages';
import type { VoicePreset } from '../lib/languages';

export type TranslatorMode = 'write' | 'voice-input' | 'live';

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
  onOpenHistory: () => void;
}

const MODE_OPTIONS: Array<{
  id: TranslatorMode;
  label: string;
  shortLabel: string;
  icon: typeof Languages;
}> = [
  { id: 'write', label: 'Writing translate', shortLabel: 'Write', icon: Languages },
  { id: 'voice-input', label: 'Voice input', shortLabel: 'Voice', icon: Mic },
  { id: 'live', label: 'Live translate', shortLabel: 'Live', icon: AudioLines },
];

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
  onOpenHistory,
}: TranslatorToolbarProps) {
  const [optionsOpen, setOptionsOpen] = useState(false);
  const hasCustomOptions = Boolean(glossary.trim()) || echoTargetLanguage || voiceName !== 'mirror';

  return (
    <div className="shrink-0 space-y-2 px-3 pt-2.5 pb-1.5 sm:space-y-2.5 sm:px-5 sm:pt-3 sm:pb-2">
      {/* Row 1: Mode Menu Bar */}
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2">
        <nav
          role="tablist"
          aria-label="Translation mode"
          className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-none sm:gap-2"
        >
          {MODE_OPTIONS.map((item) => {
            const Icon = item.icon;
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeMode(item.id)}
                className={`flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors whitespace-nowrap sm:flex-none sm:px-3.5 sm:text-[13px] ${
                  active
                    ? 'border-[#D4D4CE] bg-[#EAEAE5] text-[#141413]'
                    : 'border-[#E4E4DF] bg-white text-[#52524E] hover:border-[#C8C8C0] hover:text-[#141413]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate sm:hidden">{item.shortLabel}</span>
                <span className="hidden sm:inline">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOptionsOpen((prev) => !prev)}
            aria-expanded={optionsOpen}
            aria-label="Voice and glossary options"
            title="Voice and glossary options"
            className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              optionsOpen || hasCustomOptions
                ? 'border-[#141413] bg-[#EAEAE5] text-[#141413]'
                : 'border-[#E4E4DF] bg-white text-[#52524E] hover:border-[#C8C8C0] hover:text-[#141413]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden md:inline">Options</span>
          </button>

          <button
            type="button"
            onClick={onOpenHistory}
            aria-label="Open conversation history"
            title="Conversation history"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E4E4DF] bg-white text-[#52524E] transition-colors hover:border-[#141413] hover:text-[#141413] lg:hidden"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Row 2: Centered Language Pair Bar (matches reference screenshots) */}
      <div className="mx-auto flex h-11 max-w-6xl items-center justify-center rounded-xl border border-[#E4E4DF] bg-white px-2 sm:h-12 sm:px-4">
        <div className="flex w-full max-w-lg items-center justify-between gap-1 sm:justify-center sm:gap-3">
          <label htmlFor="source-lang-select" className="sr-only">
            Source language
          </label>
          <select
            id="source-lang-select"
            value={sourceLanguageCode}
            onChange={(e) => onChangeSourceLanguage(e.target.value)}
            className="h-9 min-w-0 flex-1 cursor-pointer truncate bg-transparent px-1.5 text-center text-sm font-medium text-[#141413] focus:outline-none sm:flex-none sm:px-2 sm:text-left"
          >
            <option value={AUTO_LANGUAGE.code}>{AUTO_LANGUAGE.name}</option>
            {LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.name}
              </option>
            ))}
          </select>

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
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#52524E] transition-colors hover:bg-[#F2F2EF] hover:text-[#141413] disabled:opacity-35 disabled:hover:bg-transparent"
          >
            <ArrowLeftRight className="h-4 w-4" />
          </button>

          <label htmlFor="target-lang-select" className="sr-only">
            Target language
          </label>
          <select
            id="target-lang-select"
            value={targetLanguageCode}
            onChange={(e) => onChangeTargetLanguage(e.target.value)}
            className="h-9 min-w-0 flex-1 cursor-pointer truncate bg-transparent px-1.5 text-center text-sm font-medium text-[#141413] focus:outline-none sm:flex-none sm:px-2 sm:text-left"
          >
            {LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Collapsible Voice, Echo & Glossary Strip */}
      {optionsOpen && (
        <div className="mx-auto max-w-6xl rounded-xl border border-[#E4E4DF] bg-white px-3 py-3 sm:px-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-lg border border-[#E4E4DF] bg-[#F8F8F7] px-2.5">
                <Volume2 className="h-3.5 w-3.5 shrink-0 text-[#666661]" />
                <label htmlFor="voice-select" className="sr-only">
                  Output voice
                </label>
                <select
                  id="voice-select"
                  value={voiceName}
                  onChange={(e) => onChangeVoice(e.target.value)}
                  className="h-9 max-w-[168px] bg-transparent pr-1 text-sm font-medium text-[#141413] focus:outline-none"
                >
                  <option value="mirror">Mirror speaker</option>
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.display_name}
                    </option>
                  ))}
                </select>
              </div>

              {mode === 'live' && (
                <button
                  type="button"
                  onClick={onToggleEcho}
                  aria-pressed={echoTargetLanguage}
                  className={`h-9 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    echoTargetLanguage
                      ? 'border-[#141413] bg-[#141413] text-white'
                      : 'border-[#E4E4DF] bg-white text-[#52524E] hover:border-[#141413] hover:text-[#141413]'
                  }`}
                >
                  Echo target
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setOptionsOpen(false)}
              aria-label="Close options"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#666661] hover:bg-[#F2F2EF] hover:text-[#141413]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 border-t border-[#EEEEEA] pt-3">
            <label
              htmlFor="glossary-input"
              className="flex items-center gap-1.5 text-xs font-medium text-[#141413]"
            >
              <BookOpen className="h-3.5 w-3.5 text-[#666661]" />
              <span>Glossary</span>
            </label>
            <input
              id="glossary-input"
              type="text"
              maxLength={400}
              value={glossary}
              onChange={(e) => onChangeGlossary(e.target.value)}
              placeholder="e.g. Parla = Parla, onboarding = incorporación"
              className="mt-1.5 h-9 w-full rounded-lg border border-[#E4E4DF] bg-[#F8F8F7] px-3 text-sm text-[#141413] placeholder:text-[#8C8C85] focus:border-[#141413] focus:outline-none"
            />
          </div>
        </div>
      )}
    </div>
  );
}
