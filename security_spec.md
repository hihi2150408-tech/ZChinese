# Z-Chinese 3D Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: All unmatched paths in Firestore are denied read and write.
2. **Owner Isolation**: Users can only read/write their own `/users/{userId}` document (`userId == request.auth.uid`) and cannot self-escalate roles or inject undeclared fields.
3. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
4. **Immutable Ownership & Timestamps**: `ownerId` / `studentId` and `createdAt` are immutable after creation; timestamps must equal `request.time`.
5. **Strict Key & Size Bounds**: Every string has `.size()` bounds matching `firebase-blueprint.json`; every array has `.size() <= 100` and element type check; document IDs match `^[a-zA-Z0-9_\-]+$`.
6. **Terminal State Locking**: Once a `PronunciationSubmission` has `reviewStatus == 'approved'`, non-admin users cannot overwrite it.

## 2. The "Dirty Dozen" Attack Payloads
1. Unauthenticated read/write to `/users/uid1`.
2. Shadow field injection (`isAdmin: true`) on `/users/{uid}` create.
3. Unverified email account attempting to create an assignment.
4. Spoofing `ownerId` to another user's UID on `/assignments/{id}` create.
5. Client-forged `createdAt` timestamp not equal to `request.time`.
6. Document ID poisoning (`a/../../etc` or 200-char ID) on `/flashcards/{id}`.
7. Oversized `aiFeedback` (> 2000 chars) denial-of-wallet write on `/submissions/{id}`.
8. Mutating immutable `ownerId` during `/assignments/{id}` update.
9. Updating an already `approved` submission as a student.
10. Injecting non-string element into `masteredIds` array on `/users/{uid}`.
11. Cross-user PII read on `/users/{otherUid}`.
12. Unscoped list scraping on `/submissions` by a different student.
