import test from 'node:test';
import assert from 'node:assert/strict';
import { getDailySeed } from './prng';
import { generateTrack, sampleTrackAt, validateTrack } from './trackGen';

test('Same seed deterministically generates identical track geometry, checkpoints, and surfaces', () => {
  const t1 = generateTrack('CANYON-TEST-77', 'seeded');
  const t2 = generateTrack('CANYON-TEST-77', 'seeded');

  assert.equal(t1.biome, t2.biome);
  assert.equal(t1.totalLength, t2.totalLength);
  assert.equal(t1.samples.length, t2.samples.length);
  assert.deepEqual(t1.checkpoints, t2.checkpoints);
  assert.deepEqual(t1.startGate, t2.startGate);
  assert.deepEqual(t1.finishGate, t2.finishGate);

  for (let i = 0; i < t1.samples.length; i += 10) {
    assert.equal(t1.samples[i].x, t2.samples[i].x);
    assert.equal(t1.samples[i].y, t2.samples[i].y);
    assert.equal(t1.samples[i].z, t2.samples[i].z);
    assert.equal(t1.samples[i].surface, t2.samples[i].surface);
  }
});

test('Different seeds generate substantially different tracks', () => {
  const a = generateTrack('ALPHA-101', 'seeded');
  const b = generateTrack('OMEGA-909', 'seeded');
  assert.notEqual(a.totalLength, b.totalLength);
  const lastA = a.samples[a.samples.length - 1];
  const lastB = b.samples[b.samples.length - 1];
  const diff = Math.hypot(lastA.x - lastB.x, lastA.z - lastB.z);
  assert.ok(diff > 20, `Expected distinct endpoints, diff=${diff}`);
});

test('Daily seed rotates deterministically by date', () => {
  const d1 = getDailySeed(new Date('2026-12-02T10:00:00Z'));
  const d2 = getDailySeed(new Date('2026-12-02T23:59:59Z'));
  const d3 = getDailySeed(new Date('2026-12-03T00:00:01Z'));
  assert.equal(d1, d2);
  assert.notEqual(d1, d3);
  assert.equal(d1, 'DAILY-2026-12-02');
});

test('Generated tracks pass connectivity, clearance, slope, and checkpoint ordering validation', () => {
  const seeds = ['DAILY-2026-12-02', 'TURBO-RIDGE-412', 'GLACIER-99', '123456'];
  for (const seed of seeds) {
    const track = generateTrack(seed, 'random');
    const v = validateTrack(track);
    assert.equal(v.valid, true, `Track ${seed} failed validation: ${JSON.stringify(v)}`);
    assert.ok(v.minClearance > 0);
    assert.ok(v.rampCount >= 2);
    assert.ok(track.checkpoints.length >= 6);

    // Check spatial query along centerline stays onTrack
    const mid = track.samples[Math.floor(track.samples.length / 2)];
    const q = sampleTrackAt(track, mid.x, mid.z, mid.index);
    assert.equal(q.onTrack, true);
    assert.ok(Math.abs(q.groundY - mid.y) < 0.5);
  }
});
