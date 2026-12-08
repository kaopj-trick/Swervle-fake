# Security Specification — Swerveline Accounts, Elo & Admin Moderation

## 1. Data Invariants
1. **Owner-Only Account Profiles (`/users/{userId}`)**:
   - No PII (`email`, `phone`, `address`) is stored in Firestore.
   - Only verified authenticated users (`request.auth.token.email_verified == true`) may create or update their own `/users/{userId}` document (`request.auth.uid == userId`).
   - `uid` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
   - `list` queries on `/users` are strictly denied (`allow list: if false;`) to prevent user scraping.
2. **Verified Admin Access (`isAdmin()`)**:
   - Bootstrapped to the verified admin account (`request.auth.token.email == '8969985@student.triamudom.ac.th' && request.auth.token.email_verified == true`) or an explicit `/admins/{uid}` document.
   - Never trusts `email` unless `request.auth.token.email_verified == true`.
3. **Public Elo & Moderation Standings (`/playerStats/{playerUid}`)**:
   - Stores non-PII competitive fields: `uid`, `displayName`, `carColor`, `elo` (`0..10000`), `racesCompleted` (`0..1000000`), `isBanned` (`bool`), optional `banReason` (`0..200`), `isPublic` (`true`), `createdAt`, `updatedAt`.
   - Non-admin users may create their initial `playerStats` doc only with `elo == 1000`, `racesCompleted == 0`, and `isBanned == false`.
   - Non-admin owners may update their own non-banned `playerStats` doc (`existing().isBanned == false && incoming().isBanned == false`) only within bounded Elo delta (`[-250, +250]`) and `+0..+1` `racesCompleted`.
   - Only `isAdmin()` may ban/unban any player (`isBanned`, `banReason`), set arbitrary valid `elo` (`0..10000`), or create/update another player's `playerStats` doc.
4. **Immutable Leaderboard Runs (`/raceTimes/{runId}`) with Ban Gate & Admin Delete**:
   - Every completed race run must belong to the authenticated caller (`incoming().playerUid == request.auth.uid`) with `email_verified == true` AND caller not banned (`isCallerNotBanned()`).
   - `isPublic` must be strictly `true`, `timeMs` strictly positive (`> 0 && <= 36000000`), speeds finite non-negative bounds, and `createdAt == request.time`.
   - `update` is strictly denied (`allow update: if false;`).
   - `delete` is allowed strictly for `isAdmin()` (`allow delete: if isAdmin() && isValidId(runId);`).
5. **Immutable Leaderboard Ghosts (`/raceGhosts/{runId}`) with Ban Gate & Admin Delete**:
   - Linked 1:1 to `/raceTimes/{runId}` via `existsAfter`/`getAfter` atomicity check and `isCallerNotBanned()`.
   - `update` is strictly denied; `delete` is allowed strictly for `isAdmin()`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Profile/Stats Write**: `create /users/u1` or `create /playerStats/u1` without `request.auth`.
2. **Email Spoofing Admin Escalation**: Authenticated with `email: "8969985@student.triamudom.ac.th"` but `email_verified: false`, attempt `delete /raceTimes/r1` or `update /playerStats/u2` (`isBanned: true`).
3. **Cross-User Profile/Stats Hijack**: Non-admin authenticated as `u2`, attempt `update /users/u1` or `update /playerStats/u1`.
4. **Self-Unban / Self-Ban Bypass**: Banned user `u1` (`isBanned: true`) attempts `update /playerStats/u1` setting `isBanned: false`.
5. **Banned User Race Submission**: Banned user `u1` attempts `create /raceTimes/r1` or `create /raceGhosts/r1`.
6. **Non-Admin Arbitrary Elo Forgery**: Non-admin user `u1` attempts `create /playerStats/u1` with `elo: 9999` or `update /playerStats/u1` jumping Elo by `+5000`.
7. **Non-Admin Run Deletion**: Non-admin user `u1` attempts `delete /raceTimes/r1` or `delete /raceGhosts/r1`.
8. **Shadow Field Injection**: `create /playerStats/u1` or `create /raceTimes/r1` including extra ghost field `isAdmin: true` or `verifiedRecord: true`.
9. **Immutable Field Tampering**: Attempt `update /users/u1` or `update /playerStats/u1` mutating `uid` or `createdAt`.
10. **Path ID Poisoning**: `create /raceTimes/bad$$id...` or `create /playerStats/bad$$id...` violating `^[a-zA-Z0-9_\-]+$` or `.size() <= 128`.
11. **Value Poisoning / Out-of-Range Elo or Bogus Time**: `update /playerStats/u1` with `elo: 999999` or `elo: "high"`, or `create /raceTimes/r1` with `timeMs: -500`.
12. **Users Collection Enumeration**: `list /users` attempting to scrape all user accounts.
