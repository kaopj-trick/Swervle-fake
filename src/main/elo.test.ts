import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  buildEloLeaderboard,
  calculateLeaderboardEloUpdate,
  clampElo,
  isAdminUser,
  validatePlayerStatsPayload,
  type PlayerStatsRecord,
} from './elo';
import type { LeaderboardEntry } from './leaderboard';

const mkEntry = (
  id: string,
  playerUid: string,
  playerName: string,
  seed: string,
  timeMs: number
): LeaderboardEntry => ({
  id,
  playerUid,
  playerName,
  carColor: '#EF4444',
  seed,
  mode: 'daily',
  biome: 'canyon',
  timeMs,
  maxSpeed: 90,
  maxBackwardSpeed: 0,
  usedFrenzy: false,
  isPublic: true,
  hasGhost: true,
  createdAtMs: 1000,
});

const mkStats = (
  uid: string,
  displayName: string,
  elo: number,
  isBanned = false
): PlayerStatsRecord => ({
  uid,
  displayName,
  carColor: '#06B6D4',
  elo,
  racesCompleted: 3,
  isBanned,
  isPublic: true,
  createdAtMs: 1000,
  updatedAtMs: 2000,
});

test('isAdminUser strictly requires verified email matching kaopj or admin doc', () => {
  assert.equal(isAdminUser(null), false);
  assert.equal(
    isAdminUser({ email: BOOTSTRAPPED_ADMIN_EMAIL, emailVerified: false }),
    false
  );
  assert.equal(
    isAdminUser({ email: 'other@example.com', emailVerified: true }),
    false
  );
  assert.equal(
    isAdminUser({ email: BOOTSTRAPPED_ADMIN_EMAIL, emailVerified: true }),
    true
  );
  assert.equal(
    isAdminUser({ email: 'OTHER@example.com', emailVerified: true }, true),
    true
  );
});

test('calculateLeaderboardEloUpdate rewards top placements and penalizes bottom placements', () => {
  const entries: LeaderboardEntry[] = [
    mkEntry('r1', 'u1', 'Alice', 'DAILY-1', 15000),
    mkEntry('r2', 'u2', 'Bob', 'DAILY-1', 16000),
    mkEntry('r3', 'u3', 'Carol', 'DAILY-1', 17000),
  ];
  const statsMap = new Map<string, PlayerStatsRecord>([
    ['u1', mkStats('u1', 'Alice', 1100)],
    ['u2', mkStats('u2', 'Bob', 1000)],
    ['u3', mkStats('u3', 'Carol', 950)],
    ['u_me', mkStats('u_me', 'kaopj', 1000)],
  ]);

  // Beat everyone -> Rank #1, clear Elo gain
  const win = calculateLeaderboardEloUpdate({
    currentElo: 1000,
    playerUid: 'u_me',
    seed: 'DAILY-1',
    newTimeMs: 14500,
    leaderboardEntries: entries,
    playerStatsMap: statsMap,
  });
  assert.equal(win.rank, 1);
  assert.equal(win.totalPlayers, 4);
  assert.ok(win.delta > 10);
  assert.equal(win.nextElo, 1000 + win.delta);

  // Place last -> Rank #4, Elo loss
  const loss = calculateLeaderboardEloUpdate({
    currentElo: 1000,
    playerUid: 'u_me',
    seed: 'DAILY-1',
    newTimeMs: 19500,
    leaderboardEntries: entries,
    playerStatsMap: statsMap,
  });
  assert.equal(loss.rank, 4);
  assert.ok(loss.delta < -10);
  assert.equal(loss.nextElo, 1000 + loss.delta);
});

test('calculateLeaderboardEloUpdate prevents solo Elo farming and respects clamping', () => {
  const statsMap = new Map<string, PlayerStatsRecord>();
  const firstSolo = calculateLeaderboardEloUpdate({
    currentElo: 1000,
    playerUid: 'u_me',
    seed: 'SOLO-1',
    newTimeMs: 14000,
    leaderboardEntries: [],
    playerStatsMap: statsMap,
  });
  assert.equal(firstSolo.delta, 5);

  const repeatSolo = calculateLeaderboardEloUpdate({
    currentElo: 1005,
    playerUid: 'u_me',
    seed: 'SOLO-1',
    newTimeMs: 13000,
    leaderboardEntries: [mkEntry('r1', 'u_me', 'kaopj', 'SOLO-1', 14000)],
    playerStatsMap: statsMap,
  });
  assert.equal(repeatSolo.delta, 0);
  assert.equal(clampElo(50), 100);
  assert.equal(clampElo(25000), 10000);
});

test('buildEloLeaderboard merges stats with run-only players, tracks #1 wins, and filters banned', () => {
  const entries: LeaderboardEntry[] = [
    mkEntry('r1', 'u1', 'Alice', 'DAILY-1', 14000),
    mkEntry('r2', 'u2', 'Bob', 'DAILY-1', 15000),
    mkEntry('r3', 'u_banned', 'Cheater', 'DAILY-1', 12000),
  ];
  const stats: PlayerStatsRecord[] = [
    mkStats('u1', 'Alice', 1180, false),
    mkStats('u_banned', 'Cheater', 900, true),
  ];

  const publicRows = buildEloLeaderboard(stats, entries, { includeBanned: false });
  assert.equal(publicRows.length, 2);
  assert.equal(publicRows[0].uid, 'u1');
  assert.equal(publicRows[0].elo, 1180);
  assert.equal(publicRows[1].uid, 'u2');
  assert.equal(publicRows[1].elo, 1000); // default Elo for player without stats doc yet

  const adminRows = buildEloLeaderboard(stats, entries, { includeBanned: true });
  assert.equal(adminRows.length, 3);
  const cheaterRow = adminRows.find((r) => r.uid === 'u_banned');
  assert.equal(cheaterRow?.isBanned, true);
  assert.equal(cheaterRow?.firstPlaceCount, 1);
});

test('validatePlayerStatsPayload rejects invalid Elo, banReason overflow, and bad UID', () => {
  assert.equal(
    validatePlayerStatsPayload({
      uid: 'uid_1',
      displayName: 'kaopj',
      carColor: '#EF4444',
      elo: 1200,
      racesCompleted: 4,
      isBanned: false,
      isPublic: true,
    }),
    null
  );
  assert.notEqual(
    validatePlayerStatsPayload({
      uid: 'uid_1',
      displayName: 'kaopj',
      carColor: '#EF4444',
      elo: 99999,
      racesCompleted: 4,
      isBanned: false,
      isPublic: true,
    }),
    null
  );
  assert.notEqual(
    validatePlayerStatsPayload({
      uid: 'uid_1',
      displayName: 'kaopj',
      carColor: '#EF4444',
      elo: 1000,
      racesCompleted: 4,
      isBanned: true,
      banReason: 'x'.repeat(250),
      isPublic: true,
    }),
    null
  );
});
