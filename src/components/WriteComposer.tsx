import { useRef, useState } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { getLanguageName, getTextDirection } from '../lib/languages';

interface WriteComposerProps {
  sourceLanguageCode: string;
  targetLanguageCode: string;
  isTranslating: boolean;
  onTranslate: (text: string) => Promise<boolean>;
}

const MAX_CHARS = 4000;

export function WriteComposer({
  sourceLanguageCode,
  targetLanguageCode,
  isTranslating,
  onTranslate,
}: WriteComposerProps) {
  const [draft, setDraft] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const trimmed = draft.trim();
  const canSubmit = trimmed.length > 0 && !isTranslating;
  const inputDir = getTextDirection(draft, sourceLanguageCode);

  const submit = async () => {
    if (!canSubmit) return;
    const textToSend = trimmed;
    const ok = await onTranslate(textToSend);
    if (ok) {
      setDraft('');
      textareaRef.current?.focus();
    }
  };

  return (
    <footer className="shrink-0 border-t border-[#E4E4DF] bg-white px-4 py-3 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="write-translate-input" className="sr-only">
              Text to translate from {getLanguageName(sourceLanguageCode)} to{' '}
              {getLanguageName(targetLanguageCode)}
            </label>
            <textarea
              ref={textareaRef}
              id="write-translate-input"
              rows={2}
              maxLength={MAX_CHARS}
              dir={inputDir}
              lang={sourceLanguageCode !== 'auto' ? sourceLanguageCode : undefined}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void submit();
                }
              }}
              placeholder={`Write or paste text in ${getLanguageName(sourceLanguageCode)} to translate into ${getLanguageName(targetLanguageCode)}...`}
              className={`block max-h-40 min-h-[56px] w-full resize-y border border-[#E4E4DF] bg-[#F8F8F7] px-3 py-2 text-[15px] leading-relaxed text-[#141413] placeholder:text-[#8C8C85] focus:border-[#141413] focus:bg-white focus:outline-none ${
                inputDir === 'rtl' ? 'text-right' : 'text-left'
              }`}
            />
            <div className="mt-1.5 flex items-center justify-between text-xs text-[#8C8C85]">
              <span>Enter to translate · Shift+Enter for new line</span>
              <span className="font-mono tabular-nums">
                {draft.length} / {MAX_CHARS}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:pb-6">
            {draft.length > 0 && !isTranslating && (
              <button
                type="button"
                onClick={() => {
                  setDraft('');
                  textareaRef.current?.focus();
                }}
                className="h-11 border border-[#E4E4DF] bg-white px-3.5 text-sm font-medium text-[#666661] transition-colors hover:border-[#141413] hover:text-[#141413] whitespace-nowrap shrink-0"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!canSubmit}
              className="flex h-11 items-center justify-center gap-2 bg-[#141413] px-5 text-sm font-medium text-white transition-colors hover:bg-[#2E2E2B] disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              {isTranslating ? (
                <>
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  <span>Translating</span>
                </>
              ) : (
                <>
                  <span>Translate</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
