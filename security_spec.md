# Security Specification — PaaltjesQuiz Firestore Rules

## 1. Data Invariants
1. **No Open List Scraping**: `/rooms` MUST forbid `list` queries (`allow list: if false`) so active classroom codes cannot be enumerated. Access is strictly via exact `roomCode` (`^[A-Z0-9]{4,8}$`).
2. **Teacher Ownership on Cloud Quizzes**: Creating, updating, or deleting documents in `/quizzes/{quizId}` requires a verified signed-in user (`request.auth.token.email_verified == true`) whose `request.auth.uid == ownerId`.
3. **Immutable Creation Metadata**: `roomCode`, `createdAt`, `hostToken`, `id`, and `playerSecret` cannot be modified after document creation.
4. **Master Gate on Subcollections**: `/rooms/{roomCode}/players/{playerId}` requires `exists(/databases/$(database)/documents/rooms/$(roomCode))` on every read and write.
5. **Action-Based Updates & Strict Keys**: Every `create` enforces `keys().hasAll(...) && keys().hasOnly(...)` and every `update` uses `affectedKeys().hasOnly(...)` combined with `isValid*`.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time`.
7. **Zero PII**: No emails, phone numbers, or addresses are stored in `/rooms` or `/rooms/{roomCode}/players`.

## 2. The "Dirty Dozen" Payloads (Expected `PERMISSION_DENIED`)
1. `LIST /rooms` — Attempt to scrape all active classroom rooms.
2. `CREATE /rooms/ABCD` with extra shadow field `{ ..., isAdmin: true }` — Rejected by `keys().hasOnly(...)`.
3. `CREATE /rooms/invalid_long_id_xxx` — Rejected by `isValidRoomCode`.
4. `CREATE /rooms/ABCD` with `phase: "REVEAL_RESULT"` — Rejected because initial phase must be `'LOBBY'`.
5. `CREATE /rooms/ABCD` with client-forged timestamp `createdAt: "2020-01-01"` — Rejected by `createdAt == request.time`.
6. `UPDATE /rooms/ABCD` changing `roomCode` or `hostToken` or `createdAt` — Rejected by immutability checks.
7. `UPDATE /rooms/ABCD` with wrong `hostToken` — Rejected by `incoming().hostToken == existing().hostToken`.
8. `CREATE /rooms/NONEXISTENT/players/p1` — Rejected by Master Gate `exists(...)`.
9. `CREATE /rooms/ABCD/players/p1` with `eliminated: true` or empty `name: ""` or 1KB `name` — Rejected by `isValidPlayerCreate`.
10. `UPDATE /rooms/ABCD/players/p1` by student trying to set `eliminated: false` — Rejected because student updates only allow `['currentAnswer', 'selectedColors', 'mixedHex', 'estimateValue', 'updatedAt']` with matching `playerSecret`.
11. `CREATE /quizzes/q1` while unauthenticated or with `ownerId != request.auth.uid` — Rejected by verified-owner check.
12. `UPDATE /quizzes/q1` by a non-owner user or with unverified email — Rejected by `existing().ownerId == request.auth.uid && isVerifiedUser()`.
