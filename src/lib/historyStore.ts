import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { ConversationRecord, TurnRecord, UserProfile } from '../types';

const SAFE_LANG_REGEX = /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/;
const SAFE_SOURCE_LANG_REGEX = /^(auto|[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?)$/;

export function makeEntityId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'id';
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${cleanPrefix}_${rand}`.slice(0, 128);
}

function clampString(value: string, maxLength: number): string {
  const trimmed = value.trim();
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed;
}

function sanitizeTargetLang(code: string): string {
  const clean = code.trim();
  return SAFE_LANG_REGEX.test(clean) ? clean : 'es';
}

function sanitizeSourceLang(code: string): string {
  const clean = code.trim();
  return SAFE_SOURCE_LANG_REGEX.test(clean) ? clean : 'auto';
}

function sanitizeVoice(voiceName: string): string {
  const clean = voiceName.trim();
  if (!clean) return 'mirror';
  return clean.slice(0, 64);
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export async function ensureUserProfile(user: User): Promise<UserProfile | null> {
  if (!user.uid || !user.email) return null;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const profilePayload = {
      uid: user.uid,
      displayName: clampString(user.displayName || user.email.split('@')[0] || 'User', 120),
      email: clampString(user.email, 254),
      defaultTargetLanguage: 'es',
      defaultVoice: 'mirror',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profilePayload);
    return {
      uid: profilePayload.uid,
      displayName: profilePayload.displayName,
      email: profilePayload.email,
      defaultTargetLanguage: profilePayload.defaultTargetLanguage,
      defaultVoice: profilePayload.defaultVoice,
      createdAt: null,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPreferences(
  uid: string,
  defaultTargetLanguage: string,
  defaultVoice: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      defaultTargetLanguage: sanitizeTargetLang(defaultTargetLanguage),
      defaultVoice: sanitizeVoice(defaultVoice),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listUserConversations(uid: string): Promise<ConversationRecord[]> {
  const path = 'conversations';
  try {
    const q = query(
      collection(db, 'conversations'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    const items: ConversationRecord[] = snap.docs.map((d) => d.data() as ConversationRecord);
    items.sort((a, b) => {
      const ta = a.updatedAt?.toMillis?.() ?? 0;
      const tb = b.updatedAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listConversationTurns(
  conversationId: string,
  uid: string
): Promise<TurnRecord[]> {
  const path = `conversations/${conversationId}/turns`;
  try {
    const q = query(
      collection(db, 'conversations', conversationId, 'turns'),
      where('ownerId', '==', uid),
      limit(250)
    );
    const snap = await getDocs(q);
    const items: TurnRecord[] = snap.docs.map((d) => d.data() as TurnRecord);
    items.sort((a, b) => a.order - b.order);
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveTurnAtomically(params: {
  uid: string;
  conversation: ConversationRecord;
  isNewConversation: boolean;
  turn: TurnRecord;
  autoTitleIfUntitled?: string;
}): Promise<void> {
  const { uid, conversation, isNewConversation, turn, autoTitleIfUntitled } = params;
  const convId = conversation.id;
  const convPath = `conversations/${convId}`;
  const convRef = doc(db, 'conversations', convId);
  const turnRef = doc(db, 'conversations', convId, 'turns', turn.id);

  const safeTitle = clampString(
    autoTitleIfUntitled || conversation.title || 'Untitled conversation',
    160
  );
  const safeSourceLang = sanitizeSourceLang(conversation.sourceLanguageCode);
  const safeTargetLang = sanitizeTargetLang(conversation.targetLanguageCode);
  const safeVoice = sanitizeVoice(conversation.voiceName);
  const safeGlossary = clampString(conversation.glossary || '', 500);
  const safePreviewOrig = clampString(turn.sourceText || conversation.previewOriginal || '', 240);
  const safePreviewTrans = clampString(
    turn.translatedText || conversation.previewTranslated || '',
    240
  );
  const safeTurnCount = clampInt(conversation.turnCount, 0, 5000);
  const safeDuration = clampInt(conversation.durationSeconds, 0, 86400);

  const safeTurnSource = clampString(turn.sourceText, 4000);
  const safeTurnTranslated = clampString(turn.translatedText, 4000);

  try {
    const batch = writeBatch(db);
    if (isNewConversation) {
      batch.set(convRef, {
        id: convId,
        ownerId: uid,
        title: safeTitle || 'Untitled conversation',
        sourceLanguageCode: safeSourceLang,
        targetLanguageCode: safeTargetLang,
        voiceName: safeVoice,
        turnCount: safeTurnCount,
        durationSeconds: safeDuration,
        previewOriginal: safePreviewOrig,
        previewTranslated: safePreviewTrans,
        glossary: safeGlossary,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (autoTitleIfUntitled) {
      batch.update(convRef, {
        title: safeTitle,
        turnCount: safeTurnCount,
        durationSeconds: safeDuration,
        previewOriginal: safePreviewOrig,
        previewTranslated: safePreviewTrans,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(convRef, {
        turnCount: safeTurnCount,
        durationSeconds: safeDuration,
        previewOriginal: safePreviewOrig,
        previewTranslated: safePreviewTrans,
        sourceLanguageCode: safeSourceLang,
        targetLanguageCode: safeTargetLang,
        voiceName: safeVoice,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(turnRef, {
      id: turn.id,
      conversationId: convId,
      ownerId: uid,
      sourceText: safeTurnSource,
      translatedText: safeTurnTranslated,
      sourceLanguageCode: sanitizeSourceLang(turn.sourceLanguageCode),
      targetLanguageCode: sanitizeTargetLang(turn.targetLanguageCode),
      order: clampInt(turn.order, 0, 100000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, convPath);
  }
}

export async function saveEntireConversationBatch(
  uid: string,
  conversation: ConversationRecord,
  turns: TurnRecord[]
): Promise<void> {
  const convId = conversation.id;
  const convPath = `conversations/${convId}`;
  const convRef = doc(db, 'conversations', convId);

  try {
    const firstBatch = writeBatch(db);
    firstBatch.set(convRef, {
      id: convId,
      ownerId: uid,
      title: clampString(conversation.title || 'Untitled conversation', 160),
      sourceLanguageCode: sanitizeSourceLang(conversation.sourceLanguageCode),
      targetLanguageCode: sanitizeTargetLang(conversation.targetLanguageCode),
      voiceName: sanitizeVoice(conversation.voiceName),
      turnCount: clampInt(turns.length, 0, 5000),
      durationSeconds: clampInt(conversation.durationSeconds, 0, 86400),
      previewOriginal: clampString(
        conversation.previewOriginal || turns[0]?.sourceText || '',
        240
      ),
      previewTranslated: clampString(
        conversation.previewTranslated || turns[0]?.translatedText || '',
        240
      ),
      glossary: clampString(conversation.glossary || '', 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const firstChunk = turns.slice(0, 400);
    firstChunk.forEach((turn, idx) => {
      const turnRef = doc(db, 'conversations', convId, 'turns', turn.id);
      firstBatch.set(turnRef, {
        id: turn.id,
        conversationId: convId,
        ownerId: uid,
        sourceText: clampString(turn.sourceText, 4000),
        translatedText: clampString(turn.translatedText, 4000),
        sourceLanguageCode: sanitizeSourceLang(turn.sourceLanguageCode),
        targetLanguageCode: sanitizeTargetLang(turn.targetLanguageCode),
        order: clampInt(turn.order ?? idx, 0, 100000),
        createdAt: serverTimestamp(),
      });
    });

    await firstBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, convPath);
  }
}

export async function renameConversationInStore(
  conversationId: string,
  title: string
): Promise<void> {
  const path = `conversations/${conversationId}`;
  const cleanTitle = clampString(title || 'Untitled conversation', 160);
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      title: cleanTitle,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateConversationSettingsInStore(
  conversationId: string,
  settings: {
    sourceLanguageCode: string;
    targetLanguageCode: string;
    voiceName: string;
    glossary: string;
  }
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      sourceLanguageCode: sanitizeSourceLang(settings.sourceLanguageCode),
      targetLanguageCode: sanitizeTargetLang(settings.targetLanguageCode),
      voiceName: sanitizeVoice(settings.voiceName),
      glossary: clampString(settings.glossary, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateConversationDurationInStore(
  conversationId: string,
  durationSeconds: number
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      durationSeconds: clampInt(durationSeconds, 0, 86400),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteConversationFromStore(
  conversationId: string,
  uid: string
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    const turnsQuery = query(
      collection(db, 'conversations', conversationId, 'turns'),
      where('ownerId', '==', uid),
      limit(250)
    );
    const turnsSnap = await getDocs(turnsQuery);
    if (!turnsSnap.empty) {
      const batch = writeBatch(db);
      turnsSnap.docs.forEach((turnDoc) => {
        batch.delete(turnDoc.ref);
      });
      await batch.commit();
    }
    await deleteDoc(doc(db, 'conversations', conversationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
