import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BARRIER_CONSTANTS,
  cloneBarriers,
  generateTrackBarriers,
  resolveCarBarrierCollisions,
  stepBarriers,
} from './barriers';
import { generateTrack, sampleTrackAt } from './trackGen';

test('generateTrackBarriers creates discrete left/right barrier objects for guardrail sections', () => {
  const track = generateTrack('BARRIER-TEST-1', 'seeded');
  assert.ok(track.barriers.length > 0, 'Track should generate standalone barrier objects');

  const ids = new Set(track.barriers.map((b) => b.id));
  assert.equal(ids.size, track.barriers.length, 'Each barrier object must have a unique id');

  const regenerated = generateTrackBarriers(track.samples);
  assert.equal(regenerated.length, track.barriers.length);
  assert.equal(sampleTrackAt(track, track.barriers[0].x, track.barriers[0].z).wallPushX, 0);
});

test('resolveCarBarrierCollisions deflects hits, clears overhead jumps, and keeps barriers unknockable', () => {
  const track = generateTrack('BARRIER-COLLIDE-1', 'seeded');
  const barriers = cloneBarriers(track.barriers);
  assert.ok(barriers.length > 0);
  const target = barriers[0];

  // 1. Overhead jump clears the barrier completely without collision
  const overhead = resolveCarBarrierCollisions(
    {
      x: target.x,
      y: target.y + target.halfHeight * 2 + 1.0,
      z: target.z,
      vx: 20,
      vz: 0,
    },
    barriers
  );
  assert.equal(overhead.hitCount, 0);
  assert.equal(target.knocked, false);

  // 2. Moderate lateral scrape deflects car and leaves barrier standing
  const rx = Math.cos(target.yaw);
  const rz = -Math.sin(target.yaw);
  const scrape = resolveCarBarrierCollisions(
    {
      x: target.x - rx * (target.halfWidth + BARRIER_CONSTANTS.CAR_RADIUS - 0.15),
      y: target.y,
      z: target.z - rz * (target.halfWidth + BARRIER_CONSTANTS.CAR_RADIUS - 0.15),
      vx: rx * 10,
      vz: rz * 10,
    },
    barriers
  );
  assert.equal(scrape.hitCount, 1);
  assert.equal(scrape.knockedCount, 0);
  assert.equal(target.knocked, false);
  const deflectedDot = scrape.vx * rx + scrape.vz * rz;
  assert.ok(deflectedDot < 0, 'Moderate graze should bounce/deflect velocity away from barrier');

  // 3. High-speed / Frenzy slam still deflects car cleanly without knocking barrier off
  const slam = resolveCarBarrierCollisions(
    {
      x: target.x - rx * (target.halfWidth + BARRIER_CONSTANTS.CAR_RADIUS - 0.2),
      y: target.y,
      z: target.z - rz * (target.halfWidth + BARRIER_CONSTANTS.CAR_RADIUS - 0.2),
      vx: rx * 55,
      vz: rz * 55,
      frenzyMode: true,
    },
    barriers
  );
  assert.equal(slam.hitCount, 1);
  assert.equal(slam.knockedCount, 0);
  assert.equal(target.knocked, false);
  assert.equal(target.x, target.homeX);
  assert.equal(target.y, target.homeY);
  assert.ok(slam.vx * rx + slam.vz * rz < 0, 'High-speed slam must still bounce/deflect off barrier');

  stepBarriers(barriers, 1 / 60);
  assert.equal(target.roll, 0);
});
