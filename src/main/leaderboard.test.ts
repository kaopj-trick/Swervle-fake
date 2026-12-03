import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterAndSortLeaderboard,
  formatFirebaseAuthError,
  groupLeaderboardByPlayer,
  sanitizeDisplayName,
  sanitizeHexColor,
  sanitizeSeedForFirestore,
  validateRaceTimePayload,
  validateUserProfilePayload,
  type LeaderboardEntry,
} from './leaderboard';

const SAMPLE_ENTRIES: LeaderboardEntry[] = [
  {
    id: 'run_1',
    playerUid: 'uid_alice',
    playerName: 'Alice',
    carColor: '#EF4444',
    seed: 'DAILY-2026-12-02',
    mode: 'daily',
    biome: 'canyon',
    timeMs: 18420,
    maxSpeed: 84,
    maxBackwardSpeed: 0,
    usedFrenzy: false,
    isPublic: true,
    createdAtMs: 1000,
  },
  {
    id: 'run_2',
    playerUid: 'uid_bob',
    playerName: 'Bob',
    carColor: '#06B6D4',
    seed: 'DAILY-2026-12-02',
    mode: 'daily',
    biome: 'canyon',
    timeMs: 14933,
    maxSpeed: 120,
    maxBackwardSpeed: 118,
    usedFrenzy: true,
    isPublic: true,
    createdAtMs: 2000,
  },
  {
    id: 'run_3',
    playerUid: 'uid_alice',
    playerName: 'AlicePro',
    carColor: '#10B981',
    seed: 'DAILY-2026-12-02',
    mode: 'daily',
    biome: 'canyon',
    timeMs: 15100,
    maxSpeed: 98,
    maxBackwardSpeed: 90,
    usedFrenzy: true,
    isPublic: true,
    createdAtMs: 3000,
  },
  {
    id: 'run_4',
    playerUid: 'uid_bob',
    playerName: 'Bob',
    carColor: '#06B6D4',
    seed: 'ALPINE-77',
    mode: 'seeded',
    biome: 'alpine',
    timeMs: 22000,
    maxSpeed: 80,
    maxBackwardSpeed: 0,
    usedFrenzy: false,
    isPublic: true,
    createdAtMs: 4000,
  },
];

test('filterAndSortLeaderboard keeps every run and sorts fastest-first', () => {
  const dailyRuns = filterAndSortLeaderboard(SAMPLE_ENTRIES, {
    seedFilter: 'DAILY-2026-12-02',
  });
  assert.equal(dailyRuns.length, 3);
  assert.deepEqual(
    dailyRuns.map((r) => r.id),
    ['run_2', 'run_3', 'run_1']
  );

  const aliceAll = filterAndSortLeaderboard(SAMPLE_ENTRIES, {
    playerUidFilter: 'uid_alice',
  });
  assert.equal(aliceAll.length, 2);
  assert.deepEqual(
    aliceAll.map((r) => r.timeMs),
    [15100, 18420]
  );
});

test('groupLeaderboardByPlayer preserves every time of each player and ranks by best time', () => {
  const grouped = groupLeaderboardByPlayer(SAMPLE_ENTRIES, 'DAILY-2026-12-02');
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].playerUid, 'uid_bob');
  assert.equal(grouped[0].bestTimeMs, 14933);
  assert.equal(grouped[0].runCount, 1);

  assert.equal(grouped[1].playerUid, 'uid_alice');
  assert.equal(grouped[1].playerName, 'AlicePro');
  assert.equal(grouped[1].bestTimeMs, 15100);
  assert.equal(grouped[1].runCount, 2);
  assert.deepEqual(
    grouped[1].runs.map((r) => r.timeMs),
    [15100, 18420]
  );
});

test('sanitizers and blueprint validators reject invalid/dirty payloads', () => {
  assert.equal(sanitizeDisplayName('   '), 'Driver');
  assert.equal(sanitizeDisplayName('A'.repeat(50)).length, 32);
  assert.equal(sanitizeHexColor('bad-hex'), '#EF4444');
  assert.equal(sanitizeHexColor('#06b6d4'), '#06B6D4');
  assert.equal(sanitizeSeedForFirestore('DAILY$2026!'), 'DAILY-2026-');

  assert.equal(
    validateUserProfilePayload({
      uid: 'user_123',
      displayName: 'TurboFox',
      carColor: '#EF4444',
    }),
    null
  );

  assert.notEqual(
    validateUserProfilePayload({
      uid: 'bad/id',
      displayName: 'TurboFox',
      carColor: '#EF4444',
    }),
    null
  );

  assert.notEqual(
    validateRaceTimePayload({
      playerUid: 'user_123',
      playerName: 'TurboFox',
      carColor: '#EF4444',
      seed: 'DAILY-2026-12-02',
      mode: 'daily',
      biome: 'canyon',
      timeMs: -10,
      maxSpeed: 80,
      maxBackwardSpeed: 0,
      usedFrenzy: false,
      isPublic: true,
    }),
    null
  );

  assert.equal(
    validateRaceTimePayload({
      playerUid: 'user_123',
      playerName: 'TurboFox',
      carColor: '#EF4444',
      seed: 'DAILY-2026-12-02',
      mode: 'daily',
      biome: 'canyon',
      timeMs: 14933,
      maxSpeed: 86,
      maxBackwardSpeed: 120,
      usedFrenzy: true,
      isPublic: true,
    }),
    null
  );
});

test('formatFirebaseAuthError produces actionable messages for common auth failures', () => {
  const domainMsg = formatFirebaseAuthError(
    { code: 'auth/unauthorized-domain', message: 'Firebase: Error (auth/unauthorized-domain).' },
    'example.vercel.app'
  );
  assert.ok(domainMsg.includes('example.vercel.app'));
  assert.ok(domainMsg.includes('Authorized domains'));

  const popupMsg = formatFirebaseAuthError({ code: 'auth/popup-blocked' });
  assert.ok(popupMsg.toLowerCase().includes('popup'));

  const closedMsg = formatFirebaseAuthError({ code: 'auth/popup-closed-by-user' });
  assert.ok(closedMsg.toLowerCase().includes('closed'));
});
