# Security Specification — Parla Live Speech Translation

## 1. Data Invariants

1. **Ownership Isolation**: Every user profile (`/users/{userId}`), conversation (`/conversations/{conversationId}`), and turn (`/conversations/{conversationId}/turns/{turnId}`) is strictly readable and writable only by its verified authenticated owner (`request.auth.uid == ownerId && request.auth.token.email_verified == true`).
2. **No Blanket Reads or Listing of Users**: `/users/{userId}` forbids `list` completely and restricts `get` strictly to the profile owner.
3. **Parent-Child Master Gate**: Every operation on `/conversations/{conversationId}/turns/{turnId}` verifies ownership via the parent `/conversations/{conversationId}` document (`get` / `getAfter` on atomic batch creation) and ensures `conversationId == path conversationId`.
4. **Immutable Lineage & Temporal Integrity**: `uid`, `ownerId`, `id`, `conversationId`, and `createdAt` cannot be modified after creation. `createdAt` and `updatedAt` must strictly equal `request.time`.
5. **Strict Key & Volumetric Boundaries**: Every create validates exact required and allowed keys (`hasAll` + `hasOnly`). Every update uses action-based `affectedKeys().hasOnly(...)` wrapped by `isValid[Entity](incoming())`. Every string enforces explicit `.size()` matching `firebase-blueprint.json`.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Identity Spoofing on Conversation Create**: `{ id: "c1", ownerId: "victim-uid", ... }` -> DENIED (`ownerId != request.auth.uid`).
2. **Shadow Field Injection on User Create**: `{ uid: "me", ..., isAdmin: true }` -> DENIED (`hasOnly` rejects `isAdmin`).
3. **PII Cross-User Read**: User A reads `/users/user-b` -> DENIED (`userId != request.auth.uid`).
4. **Unverified Email Write**: Auth token has `email_verified: false` creating `/conversations/c1` -> DENIED (`isVerified()` fails).
5. **ID Poisoning**: Document path `/conversations/<150-char-junk>` -> DENIED (`isValidId` fails).
6. **Unscoped List Query**: Client runs `list /conversations` without `where('ownerId', '==', uid)` -> DENIED (`resource.data.ownerId == request.auth.uid`).
7. **Orphaned Turn Create**: Turn written under `/conversations/nonexistent/turns/t1` -> DENIED (`parent` check fails).
8. **Cross-Owner Turn Injection**: Attacker writes turn into victim's conversation -> DENIED (parent `ownerId != request.auth.uid`).
9. **Immutable Owner Tampering**: Owner updates conversation `{ ownerId: "other-uid" }` -> DENIED (`affectedKeys` and `incoming().ownerId == existing().ownerId`).
10. **Forged Timestamp**: Client creates turn with `createdAt: "2020-01-01T00:00:00Z"` -> DENIED (`createdAt == request.time`).
11. **Value Poisoning on Update**: Owner updates `title` with a 5,000-char string -> DENIED (`isValidConversation` enforces `title.size() <= 160`).
12. **Turn Text Oversize / Denial of Wallet**: Turn `sourceText` has 10,000 characters -> DENIED (`sourceText.size() <= 4000`).

## 3. Rules Verification Plan

- Lint `DRAFT_firestore.rules` with `@firebase/eslint-plugin-security-rules` until zero errors or warnings remain.
- Review each collection against Identity Spoofing, Shadow Updates, Email Spoofing, PII Isolation, Query Trust, and Value Poisoning.
- Finalize `firestore.rules` and deploy via `DeployRules` RPC.
