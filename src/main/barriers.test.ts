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

test('resolveCarBarrierCollisions deflects moderate hits, clears overhead jumps, and knocks barriers on hard hits', () => {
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

  // 3. High-speed slam knocks that specific barrier object loose and launches it
  const slam = resolveCarBarrierCollisions(
    {
      x: target.x - rx * (target.halfWidth + BARRIER_CONSTANTS.CAR_RADIUS - 0.2),
      y: target.y,
      z: target.z - rz * (target.halfWidth + BARRIER_CONSTANTS.CAR_RADIUS - 0.2),
      vx: rx * 42,
      vz: rz * 42,
    },
    barriers
  );
  assert.equal(slam.hitCount, 1);
  assert.equal(slam.knockedCount, 1);
  assert.equal(target.knocked, true);
  assert.ok(target.vy > 0, 'Knocked barrier should lift off the ground');

  const startY = target.y;
  for (let i = 0; i < 20; i++) {
    stepBarriers(barriers, 1 / 60);
  }
  assert.notEqual(target.y, startY);
  assert.notEqual(target.roll, 0);

  // Resetting clones all barriers back to home poses
  const reset = cloneBarriers(track.barriers);
  assert.equal(reset[0].knocked, false);
  assert.equal(reset[0].x, target.homeX);
  assert.equal(reset[0].roll, 0);
});
