import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEffectivePersonalBestMs,
  filterAndSortLeaderboard,
  formatFirebaseAuthError,
  getGhostListSignature,
  groupLeaderboardByPlayer,
  isLocalPbGhostValid,
  mergeGhostRecordings,
  prepareGhostFramesForFirestore,
  sanitizeDisplayName,
  sanitizeHexColor,
  sanitizeSeedForFirestore,
  selectLeaderboardGhostEntries,
  splitGhostFramesAndInputMasks,
  validateRaceGhostInputsPayload,
  validateRaceGhostPayload,
  validateRaceTimePayload,
  validateUserProfilePayload,
  type LeaderboardEntry,
} from './leaderboard';
import { removeMatchingRaceRecords } from './storage';
import type { GhostFrame, GhostRecording, RaceRecord } from './types';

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
    hasGhost: true,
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
    hasGhost: true,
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
    hasGhost: true,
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
    hasGhost: false,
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
      hasGhost: true,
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

test('prepareGhostFramesForFirestore downsamples cleanly while preserving endpoints and validateRaceGhostPayload checks bounds', () => {
  const frames: GhostFrame[] = Array.from({ length: 1500 }, (_, i) => ({
    t: i * 0.05,
    x: i * 0.5,
    y: 1.2345,
    z: -i * 1.1,
    yaw: 0.12345,
    pitch: 0,
    roll: 0,
    steerAngle: 0.05,
    frenzyMode: i > 750,
    keys: i % 32,
  }));

  const prepared = prepareGhostFramesForFirestore(frames, 300);
  assert.equal(prepared.length, 300);
  assert.equal(prepared[0].t, 0);
  assert.equal(prepared[0].keys, 0);
  assert.equal(prepared[prepared.length - 1].t, frames[frames.length - 1].t);
  assert.equal(prepared[0].y, 1.23);

  assert.equal(
    validateRaceGhostPayload({
      runId: 'run_123',
      playerUid: 'uid_alice',
      playerName: 'Alice',
      carColor: '#EF4444',
      seed: 'DAILY-2026-12-02',
      timeMs: 14933,
      frames: prepared,
      isPublic: true,
    }),
    null
  );

  assert.notEqual(
    validateRaceGhostPayload({
      runId: 'run_123',
      playerUid: 'uid_alice',
      playerName: 'Alice',
      carColor: '#EF4444',
      seed: 'DAILY-2026-12-02',
      timeMs: 14933,
      frames: [],
      isPublic: true,
    }),
    null
  );
});

test('selectLeaderboardGhostEntries selects fastest distinct other players and respects pinned run', () => {
  const extra: LeaderboardEntry[] = [
    ...SAMPLE_ENTRIES,
    {
      id: 'run_5',
      playerUid: 'uid_carol',
      playerName: 'Carol',
      carColor: '#F59E0B',
      seed: 'DAILY-2026-12-02',
      mode: 'daily',
      biome: 'canyon',
      timeMs: 16200,
      maxSpeed: 90,
      maxBackwardSpeed: 0,
      usedFrenzy: false,
      isPublic: true,
      hasGhost: false, // no ghost recorded
      createdAtMs: 5000,
    },
  ];

  // Signed in as Alice -> selects Bob (Carol has hasGhost: false, Alice is excluded)
  const forAlice = selectLeaderboardGhostEntries(
    extra,
    'DAILY-2026-12-02',
    'uid_alice'
  );
  assert.deepEqual(
    forAlice.map((e) => e.id),
    ['run_2']
  );

  // Guest (null uid) -> selects fastest distinct players: Bob (run_2) and Alice (run_3, faster than run_1)
  const forGuest = selectLeaderboardGhostEntries(extra, 'DAILY-2026-12-02', null);
  assert.deepEqual(
    forGuest.map((e) => e.id),
    ['run_2', 'run_3']
  );

  // Pinned specific run (run_1) puts Alice's slower run first instead of run_3
  const withPinned = selectLeaderboardGhostEntries(
    extra,
    'DAILY-2026-12-02',
    null,
    { pinnedRunId: 'run_1' }
  );
  assert.deepEqual(
    withPinned.map((e) => e.id),
    ['run_1', 'run_2']
  );

  // Own fallback picks signed-in user's fastest cloud ghost when no opponents have ghosts
  const soloOnly = extra.filter((e) => e.playerUid === 'uid_alice');
  const ownFallback = selectLeaderboardGhostEntries(
    soloOnly,
    'DAILY-2026-12-02',
    'uid_alice',
    { includeOwnFallback: true }
  );
  assert.deepEqual(
    ownFallback.map((e) => e.id),
    ['run_3']
  );
});

test('mergeGhostRecordings deduplicates, prioritizes pinned ghost, and builds stable signature', () => {
  const mkGhost = (id: string | undefined, label: string, timeMs: number): GhostRecording => ({
    id,
    seed: 'DAILY-2026-12-02',
    timeMs,
    carColor: '#06B6D4',
    createdAt: '2026-12-02T00:00:00.000Z',
    label,
    frames: [
      {
        t: 0,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        pitch: 0,
        roll: 0,
        steerAngle: 0,
        frenzyMode: false,
      },
    ],
  });

  const g1 = mkGhost('run_1', 'Alice', 16000);
  const g2 = mkGhost('run_2', 'Bob', 15000);
  const local = mkGhost(undefined, 'YOU (PB)', 17000);

  const merged = mergeGhostRecordings([g1, g2, g1], local, 'run_2');
  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.map((g) => g.label),
    ['Bob', 'Alice', 'YOU (PB)']
  );

  const sig1 = getGhostListSignature(merged);
  const sig2 = getGhostListSignature([g2, g1, local]);
  assert.equal(sig1, sig2);
});

test('computeEffectivePersonalBestMs updates PB when cloud or local runs are deleted', () => {
  const localRecords: RaceRecord[] = [
    {
      id: 'loc_1',
      seed: 'DAILY-2026-12-02',
      mode: 'daily',
      biome: 'canyon',
      timeMs: 15100,
      dateIso: '2026-12-02T00:00:00.000Z',
      usedFrenzy: true,
      maxBackwardSpeed: 90,
      maxSpeed: 98,
      remoteRunId: 'run_3',
      syncStatus: 'posted',
    },
    {
      id: 'loc_2',
      seed: 'DAILY-2026-12-02',
      mode: 'daily',
      biome: 'canyon',
      timeMs: 18420,
      dateIso: '2026-12-02T00:00:00.000Z',
      usedFrenzy: false,
      maxBackwardSpeed: 0,
      maxSpeed: 84,
      remoteRunId: 'run_1',
      syncStatus: 'posted',
    },
  ];

  // Before deletion: Alice's PB on DAILY-2026-12-02 is 15100
  assert.equal(
    computeEffectivePersonalBestMs({
      seed: 'DAILY-2026-12-02',
      userUid: 'uid_alice',
      leaderboardEntries: SAMPLE_ENTRIES,
      leaderboardSynced: true,
      localRecords,
    }),
    15100
  );

  // Delete Alice's fastest cloud run (run_3) even if localRecords still had it cached:
  const afterBestDeleted = SAMPLE_ENTRIES.filter((e) => e.id !== 'run_3');
  assert.equal(
    computeEffectivePersonalBestMs({
      seed: 'DAILY-2026-12-02',
      userUid: 'uid_alice',
      leaderboardEntries: afterBestDeleted,
      leaderboardSynced: true,
      localRecords,
    }),
    18420
  );

  // Delete all of Alice's runs on that track -> PB becomes null
  const afterAllDeleted = afterBestDeleted.filter((e) => e.id !== 'run_1');
  assert.equal(
    computeEffectivePersonalBestMs({
      seed: 'DAILY-2026-12-02',
      userUid: 'uid_alice',
      leaderboardEntries: afterAllDeleted,
      leaderboardSynced: true,
      localRecords,
    }),
    null
  );

  // Guest mode (signed out) updates PB when local record is removed
  assert.equal(
    computeEffectivePersonalBestMs({
      seed: 'DAILY-2026-12-02',
      userUid: null,
      leaderboardEntries: [],
      leaderboardSynced: false,
      localRecords,
    }),
    15100
  );
  const cleanedLocal = removeMatchingRaceRecords(localRecords, [
    { runId: 'run_3', seed: 'DAILY-2026-12-02', timeMs: 15100 },
  ]);
  assert.equal(cleanedLocal.length, 1);
  assert.equal(
    computeEffectivePersonalBestMs({
      seed: 'DAILY-2026-12-02',
      userUid: null,
      leaderboardEntries: [],
      leaderboardSynced: false,
      localRecords: cleanedLocal,
    }),
    18420
  );
});

test('isLocalPbGhostValid invalidates deleted PB ghosts when synced to cloud', () => {
  const ghost: GhostRecording = {
    seed: 'DAILY-2026-12-02',
    timeMs: 15100,
    carColor: '#10B981',
    createdAt: '2026-12-02T00:00:00.000Z',
    frames: [
      {
        t: 0,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        pitch: 0,
        roll: 0,
        steerAngle: 0,
        frenzyMode: false,
      },
    ],
  };

  assert.equal(
    isLocalPbGhostValid({
      seed: 'DAILY-2026-12-02',
      localPbGhost: ghost,
      isImportedGhost: false,
      userUid: 'uid_alice',
      leaderboardEntries: SAMPLE_ENTRIES,
      leaderboardSynced: true,
    }),
    true
  );

  assert.equal(
    isLocalPbGhostValid({
      seed: 'DAILY-2026-12-02',
      localPbGhost: ghost,
      isImportedGhost: false,
      userUid: 'uid_alice',
      leaderboardEntries: SAMPLE_ENTRIES.filter((e) => e.id !== 'run_3'),
      leaderboardSynced: true,
    }),
    false
  );
});

test('splitGhostFramesAndInputMasks isolates input bitmasks from pose frames and validates payloads', () => {
  const withInputs: GhostFrame[] = [
    {
      t: 0,
      x: 1,
      y: 2,
      z: 3,
      yaw: 0.1,
      pitch: 0,
      roll: 0,
      steerAngle: 0.05,
      frenzyMode: false,
      keys: 9,
    },
    {
      t: 0.05,
      x: 2,
      y: 2,
      z: 3,
      yaw: 0.2,
      pitch: 0,
      roll: 0,
      steerAngle: -0.1,
      frenzyMode: true,
      keys: 22,
    },
  ];
  const split = splitGhostFramesAndInputMasks(withInputs);
  assert.deepEqual(split.keyMasks, [9, 22]);
  assert.equal('keys' in split.poseFrames[0], false);
  assert.equal('keys' in split.poseFrames[1], false);

  const legacyWithoutInputs: GhostFrame[] = split.poseFrames;
  const legacySplit = splitGhostFramesAndInputMasks(legacyWithoutInputs);
  assert.equal(legacySplit.keyMasks, null);

  assert.equal(
    validateRaceGhostInputsPayload({
      runId: 'run_abc',
      playerUid: 'uid_alice',
      seed: 'DAILY-2026-12-09',
      keyMasks: [9, 22],
      isPublic: true,
    }),
    null
  );
  assert.notEqual(
    validateRaceGhostInputsPayload({
      runId: 'run_abc',
      playerUid: 'uid_alice',
      seed: 'DAILY-2026-12-09',
      keyMasks: [9, 32],
      isPublic: true,
    }),
    null
  );
  assert.notEqual(
    validateRaceGhostInputsPayload({
      runId: 'run_abc',
      playerUid: 'uid_alice',
      seed: 'DAILY-2026-12-09',
      keyMasks: [],
      isPublic: true,
    }),
    null
  );
});
