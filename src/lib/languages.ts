export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
}

export const AUTO_LANGUAGE: LanguageOption = {
  code: 'auto',
  name: 'Auto-detect',
  nativeName: 'Any language',
};

export const LANGUAGES: LanguageOption[] = [
  { code: 'fa', name: 'Persian', nativeName: 'فارسی' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  { code: 'ko', name: 'Korean', nativeName: '한국어' },
  { code: 'zh-CN', name: 'Chinese (Simplified)', nativeName: '简体中文' },
  { code: 'zh-TW', name: 'Chinese (Traditional)', nativeName: '繁體中文' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  { code: 'nl', name: 'Dutch', nativeName: 'Nederlands' },
  { code: 'pl', name: 'Polish', nativeName: 'Polski' },
  { code: 'sv', name: 'Swedish', nativeName: 'Svenska' },
  { code: 'no', name: 'Norwegian', nativeName: 'Norsk' },
  { code: 'da', name: 'Danish', nativeName: 'Dansk' },
  { code: 'fi', name: 'Finnish', nativeName: 'Suomi' },
  { code: 'el', name: 'Greek', nativeName: 'Ελληνικά' },
  { code: 'he', name: 'Hebrew', nativeName: 'עברית' },
  { code: 'th', name: 'Thai', nativeName: 'ไทย' },
  { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { code: 'ms', name: 'Malay', nativeName: 'Bahasa Melayu' },
  { code: 'fil', name: 'Filipino', nativeName: 'Filipino' },
  { code: 'uk', name: 'Ukrainian', nativeName: 'Українська' },
  { code: 'cs', name: 'Czech', nativeName: 'Čeština' },
  { code: 'ro', name: 'Romanian', nativeName: 'Română' },
  { code: 'hu', name: 'Hungarian', nativeName: 'Magyar' },
  { code: 'bg', name: 'Bulgarian', nativeName: 'Български' },
  { code: 'hr', name: 'Croatian', nativeName: 'Hrvatski' },
  { code: 'sk', name: 'Slovak', nativeName: 'Slovenčina' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو' },
  { code: 'sw', name: 'Swahili', nativeName: 'Kiswahili' },
  { code: 'ca', name: 'Catalan', nativeName: 'Català' },
  { code: 'yue', name: 'Cantonese', nativeName: '廣東話' },
];

export const QUICK_PAIRS: Array<{ source: string; target: string; label: string }> = [
  { source: 'de', target: 'fa', label: 'German → Persian' },
  { source: 'fa', target: 'de', label: 'Persian → German' },
  { source: 'en', target: 'fa', label: 'English → Persian' },
  { source: 'de', target: 'en', label: 'German → English' },
  { source: 'de', target: 'ar', label: 'German → Arabic' },
  { source: 'de', target: 'tr', label: 'German → Turkish' },
];

export interface VoicePreset {
  id: string;
  display_name: string;
  description?: string;
  gender?: string;
  language_code?: string;
}

export const FALLBACK_VOICES: VoicePreset[] = [
  { id: 'Kore', display_name: 'Kore', description: 'Firm, clear' },
  { id: 'Zephyr', display_name: 'Zephyr', description: 'Bright, natural' },
  { id: 'Puck', display_name: 'Puck', description: 'Upbeat, conversational' },
  { id: 'Charon', display_name: 'Charon', description: 'Calm, informative' },
  { id: 'Fenrir', display_name: 'Fenrir', description: 'Warm, expressive' },
  { id: 'Aoede', display_name: 'Aoede', description: 'Light, smooth' },
  { id: 'Leda', display_name: 'Leda', description: 'Youthful, poised' },
  { id: 'Orus', display_name: 'Orus', description: 'Steady, grounded' },
];

export function getLanguageName(code: string): string {
  if (code === 'auto') return 'Auto-detect';
  const match = LANGUAGES.find((l) => l.code === code);
  if (match) return match.name;
  const base = code.split('-')[0];
  const baseMatch = LANGUAGES.find((l) => l.code === base);
  return baseMatch ? baseMatch.name : code;
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const RTL_LANG_CODES = new Set(['fa', 'ar', 'he', 'ur', 'ps', 'sd', 'yi']);
const RTL_CHAR_REGEX = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

export function isRtlLanguage(code: string): boolean {
  if (!code) return false;
  const base = code.toLowerCase().split('-')[0];
  return RTL_LANG_CODES.has(base);
}

export function getTextDirection(text: string, languageCode?: string): 'rtl' | 'ltr' {
  if (languageCode && isRtlLanguage(languageCode)) {
    return 'rtl';
  }
  const trimmed = text.trim();
  if (trimmed && RTL_CHAR_REGEX.test(trimmed)) {
    // Check if the first strong directional character is RTL.
    const firstStrong = trimmed.match(/[\p{L}]/u)?.[0];
    if (firstStrong && RTL_CHAR_REGEX.test(firstStrong)) {
      return 'rtl';
    }
  }
  return 'ltr';
}
