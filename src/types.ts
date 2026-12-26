import type { Timestamp } from 'firebase/firestore';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  defaultTargetLanguage: string;
  defaultVoice: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ConversationRecord {
  id: string;
  ownerId: string;
  title: string;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  voiceName: string;
  turnCount: number;
  durationSeconds: number;
  previewOriginal: string;
  previewTranslated: string;
  glossary: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TurnRecord {
  id: string;
  conversationId: string;
  ownerId: string;
  sourceText: string;
  translatedText: string;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  order: number;
  createdAt?: Timestamp | null;
  /** Local-only flag for an utterance currently being transcribed. */
  isStreaming?: boolean;
  /** Local-only ISO time string fallback when not yet fetched from server. */
  localTimestamp?: string;
}

export type LiveConnectionState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'translating'
  | 'error';
