# Security Specification — Swerveline Accounts & Global Leaderboard

## 1. Data Invariants
1. **Owner-Only Account Profiles (`/users/{userId}`)**:
   - No PII (`email`, `phone`, `address`) is stored in Firestore.
   - Only verified authenticated users (`request.auth.token.email_verified == true`) may create or update their own `/users/{userId}` document (`request.auth.uid == userId`).
   - `uid` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
   - `list` queries on `/users` are strictly denied (`allow list: if false;`) to prevent user scraping.
2. **Immutable Leaderboard Runs (`/raceTimes/{runId}`)**:
   - Every completed race run must belong to the authenticated caller (`incoming().playerUid == request.auth.uid`) with `email_verified == true`.
   - `isPublic` must be strictly `true`, optional `hasGhost` (when present) must be `bool`, `timeMs` must be strictly positive (`> 0 && <= 36000000`), speeds non-negative finite bounds, and `createdAt == request.time`.
   - `update` and `delete` are strictly denied (`allow update, delete: if false;`) so submitted times cannot be altered or forged retroactively.
   - `list` queries require `resource.data.isPublic == true` enforced on the rule side (`allow list: if existing().isPublic == true;`).
3. **Immutable Leaderboard Ghosts (`/raceGhosts/{runId}`)**:
   - Linked 1:1 to `/raceTimes/{runId}` via `existsAfter`/`getAfter` atomicity check so orphaned or mismatched ghost records cannot be created.
   - `frames` list is strictly bounded (`size() >= 1 && size() <= 1200`) with Total Array Guarding validating `frames[0]` map keys and field types.
   - `isPublic == true` enforced on `get` and `list`; `update` and `delete` are strictly denied.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Profile Read/Write**: `get /users/u1` or `create /users/u1` without `request.auth`.
2. **Unverified Email Write**: `create /users/u1`, `create /raceTimes/r1`, or `create /raceGhosts/r1` with `email_verified: false` (spoofed unverified token).
3. **Cross-User Profile Hijack**: Authenticated as `u2`, attempt `update /users/u1` or `create /users/u1` with `uid: "u1"`.
4. **UID Spoofing on Leaderboard/Ghost Create**: Authenticated as `u2`, attempt `create /raceTimes/r1` or `create /raceGhosts/r1` with `playerUid: "u1"`.
5. **Shadow Field Injection on Profile**: `create /users/u1` including extra ghost field `isAdmin: true`.
6. **Shadow Field Injection on RaceTime/RaceGhost**: `create /raceTimes/r1` or `create /raceGhosts/r1` including extra ghost field `verifiedRecord: true`.
7. **Immutable Field Tampering**: `update /users/u1` attempting to mutate `uid` or `createdAt`.
8. **Client-Forged Timestamp**: `create /raceTimes/r1` or `create /raceGhosts/r1` with client-supplied past timestamp `createdAt != request.time`.
9. **Path ID Poisoning**: `create /raceTimes/bad$$id...` or `create /raceGhosts/bad$$id...` violating `^[a-zA-Z0-9_\-]+$` or `.size() <= 128`.
10. **Negative / Bogus Time or Oversized Frame Array Poisoning**: `create /raceTimes/r1` with `timeMs: -500` or `create /raceGhosts/r1` with `frames: []` or `frames.size() > 1200`.
11. **Orphaned Ghost Creation / Retroactive Edit**: `create /raceGhosts/r1` without matching `/raceTimes/r1` in the same batch, or `update /raceTimes/r1` / `update /raceGhosts/r1`.
12. **Users Collection Enumeration**: `list /users` attempting to scrape all user accounts.
