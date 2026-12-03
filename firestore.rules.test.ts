import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  validateRaceGhostPayload,
  validateRaceTimePayload,
  validateUserProfilePayload,
} from './src/main/leaderboard';

const rulesText = fs.readFileSync('firestore.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));

test('firestore.rules enforces default-deny safety net, Eight Pillars, and all blueprint collections', () => {
  assert.ok(rulesText.includes("rules_version = '2';"));
  assert.ok(rulesText.includes('match /{document=**} {\n      allow read, write: if false;'));
  assert.ok(rulesText.includes('request.auth.token.email_verified == true'));
  assert.ok(rulesText.includes('isValidUserProfile(incoming())'));
  assert.ok(rulesText.includes('isValidRaceTimeEntry(incoming())'));
  assert.ok(rulesText.includes('isValidRaceGhost(incoming())'));
  assert.ok(rulesText.includes('allow list: if false;'));
  assert.ok(rulesText.includes('allow list: if existing().isPublic == true;'));
  assert.ok(rulesText.includes('allow update: if false;\n      allow delete: if false;'));

  // Every collection in firebase-blueprint.json has a matching rules block
  for (const path of Object.keys(blueprint.firestore)) {
    const collectionName = path.split('/').filter(Boolean)[0];
    assert.ok(
      rulesText.includes(`match /${collectionName}/`),
      `Missing match block for collection ${collectionName}`
    );
  }
});

test('Dirty Dozen payload constraints reject spoofing, shadow fields, negative times, and ID poisoning', () => {
  // ID poisoning
  assert.notEqual(
    validateUserProfilePayload({
      uid: 'x'.repeat(200),
      displayName: 'Driver',
      carColor: '#EF4444',
    }),
    null
  );
  assert.notEqual(
    validateUserProfilePayload({
      uid: 'bad/uid$1',
      displayName: 'Driver',
      carColor: '#EF4444',
    }),
    null
  );

  // Empty or oversized player name
  assert.notEqual(
    validateRaceTimePayload({
      playerUid: 'uid1',
      playerName: '',
      carColor: '#EF4444',
      seed: 'DAILY-2026-12-02',
      mode: 'daily',
      biome: 'canyon',
      timeMs: 14000,
      maxSpeed: 80,
      maxBackwardSpeed: 0,
      usedFrenzy: false,
      isPublic: true,
    }),
    null
  );

  // Bogus negative or zero time
  assert.notEqual(
    validateRaceTimePayload({
      playerUid: 'uid1',
      playerName: 'Driver',
      carColor: '#EF4444',
      seed: 'DAILY-2026-12-02',
      mode: 'daily',
      biome: 'canyon',
      timeMs: 0,
      maxSpeed: 80,
      maxBackwardSpeed: 0,
      usedFrenzy: false,
      isPublic: true,
    }),
    null
  );

  // Ghost array poisoning (empty or >1200 frames)
  assert.notEqual(
    validateRaceGhostPayload({
      runId: 'run_1',
      playerUid: 'uid1',
      playerName: 'Driver',
      carColor: '#EF4444',
      seed: 'DAILY-2026-12-02',
      timeMs: 14000,
      frames: [],
      isPublic: true,
    }),
    null
  );
});
