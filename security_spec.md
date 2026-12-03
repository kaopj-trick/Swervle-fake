# Security Specification — Swerveline Accounts & Global Leaderboard

## 1. Data Invariants
1. **Owner-Only Account Profiles (`/users/{userId}`)**:
   - No PII (`email`, `phone`, `address`) is stored in Firestore.
   - Only verified authenticated users (`request.auth.token.email_verified == true`) may create or update their own `/users/{userId}` document (`request.auth.uid == userId`).
   - `uid` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
   - `list` queries on `/users` are strictly denied (`allow list: if false;`) to prevent user scraping.
2. **Immutable Leaderboard Runs (`/raceTimes/{runId}`)**:
   - Every completed race run must belong to the authenticated caller (`incoming().playerUid == request.auth.uid`) with `email_verified == true`.
   - `isPublic` must be strictly `true`, `timeMs` must be strictly positive (`> 0 && <= 36000000`), speeds non-negative finite bounds, and `createdAt == request.time`.
   - `update` and `delete` are strictly denied (`allow update, delete: if false;`) so submitted times cannot be altered or forged retroactively.
   - `list` queries require `resource.data.isPublic == true` enforced on the rule side (`allow list: if existing().isPublic == true;`).

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Profile Read/Write**: `get /users/u1` or `create /users/u1` without `request.auth`.
2. **Unverified Email Write**: `create /users/u1` or `create /raceTimes/r1` with `email_verified: false` (spoofed unverified token).
3. **Cross-User Profile Hijack**: Authenticated as `u2`, attempt `update /users/u1` or `create /users/u1` with `uid: "u1"`.
4. **UID Spoofing on Leaderboard Create**: Authenticated as `u2`, attempt `create /raceTimes/r1` with `playerUid: "u1"`.
5. **Shadow Field Injection on Profile**: `create /users/u1` including extra ghost field `isAdmin: true`.
6. **Shadow Field Injection on RaceTime**: `create /raceTimes/r1` including extra ghost field `verifiedRecord: true`.
7. **Immutable Field Tampering**: `update /users/u1` attempting to mutate `uid` or `createdAt`.
8. **Client-Forged Timestamp**: `create /raceTimes/r1` with client-supplied past timestamp `createdAt != request.time`.
9. **Path ID Poisoning**: `create /raceTimes/bad$$id_longer_than_allowed_or_invalid_chars` violating `^[a-zA-Z0-9_\-]+$` or `.size() <= 128`.
10. **Negative / Bogus Time Value Poisoning**: `create /raceTimes/r1` with `timeMs: -500` or `timeMs: 0` or `playerName: ""` or 10KB `playerName`.
11. **Leaderboard Retroactive Edit**: Authenticated owner `u1` attempting `update /raceTimes/r1` to lower `timeMs`.
12. **Users Collection Enumeration**: `list /users` attempting to scrape all user accounts.
