import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialVehicleState,
  evaluateFrenzyMode,
  PHYSICS_CONSTANTS,
  stepVehiclePhysics,
} from './physics';
import { generateTrack } from './trackGen';
import {
  COUNTDOWN_CONSTANTS,
  createCountdownState,
  createRaceSession,
  decodeControlInput,
  encodeControlInput,
  recoverToCheckpoint,
  sampleGhostAtTime,
  sampleGhostReplay,
  stepCountdown,
  updateRaceSession,
} from './raceSession';
import type { ControlInput, SurfaceQueryResult, SurfaceType } from './types';

const FLAT_INPUT: ControlInput = {
  throttle: false,
  reverse: false,
  left: false,
  right: false,
  handbrake: false,
};

function makeFlatSampler(surface: SurfaceType = 'asphalt', isRampLip = false) {
  return (x: number, z: number, hintIdx: number): SurfaceQueryResult => ({
    groundY: 0,
    nx: 0,
    ny: 1,
    nz: 0,
    surface,
    onTrack: true,
    isRamp: isRampLip,
    isRampLip,
    nearestSampleIndex: hintIdx,
    nearestProgress: 0.1,
    lateralOffset: 0,
    wallPushX: 0,
    wallPushZ: 0,
    hasGuardrail: false,
  });
}

test('Frenzy Mode evaluator matches exact state transition table', () => {
  // Moving forward -> OFF
  assert.equal(evaluateFrenzyMode(0, true).frenzyMode, false);
  // Moving backward at 20, reverse held -> OFF
  assert.equal(evaluateFrenzyMode(20, true).frenzyMode, false);
  // Moving backward at 30, reverse held -> OFF (strictly > 30)
  assert.equal(evaluateFrenzyMode(30, true).frenzyMode, false);
  // Moving backward at 31, reverse held -> ON
  const on = evaluateFrenzyMode(31, true);
  assert.equal(on.frenzyMode, true);
  assert.equal(
    on.backwardAcceleration,
    2 * PHYSICS_CONSTANTS.NORMAL_FORWARD_ACCEL
  );
  assert.equal(on.backwardSpeedLimit, Infinity);

  // Moving backward at 100, reverse held -> ON
  assert.equal(evaluateFrenzyMode(100, true).frenzyMode, true);
  // Moving backward at 100, reverse released -> OFF
  const released = evaluateFrenzyMode(100, false);
  assert.equal(released.frenzyMode, false);
  assert.equal(
    released.backwardAcceleration,
    PHYSICS_CONSTANTS.NORMAL_BACKWARD_ACCEL
  );
  assert.equal(
    released.backwardSpeedLimit,
    PHYSICS_CONSTANTS.NORMAL_BACKWARD_SPEED_LIMIT
  );
  // Moving backward at 100, reverse pressed again -> ON
  assert.equal(evaluateFrenzyMode(100, true).frenzyMode, true);
  // Moving backward at 30 or below -> OFF
  assert.equal(evaluateFrenzyMode(30, true).frenzyMode, false);
});

test('Frenzy Mode full physics simulation: 2x accel, uncapped speed (>500), release/re-engage, drop <=30', () => {
  const track = generateTrack('UNIT-TEST-FLAT', 'seeded');
  const flatAsphalt = makeFlatSampler('asphalt');
  let state = createInitialVehicleState(track);
  // Place facing -Z (yaw = 0) at origin
  state.x = 0;
  state.y = 0;
  state.z = 0;
  state.yaw = 0;

  assert.equal(state.frenzyMode, false);

  // 1. Accelerate backward from rest holding reverse until crossing 30
  const reverseInput: ControlInput = { ...FLAT_INPUT, reverse: true };
  let saw20Off = false;
  let saw30Off = false;
  let sawActivation = false;

  for (let i = 0; i < 600; i++) {
    state = stepVehiclePhysics(
      state,
      reverseInput,
      track,
      PHYSICS_CONSTANTS.FIXED_DT,
      flatAsphalt
    );
    if (state.backwardSpeed >= 19.5 && state.backwardSpeed <= 20.5) {
      assert.equal(state.frenzyMode, false);
      saw20Off = true;
    }
    if (state.backwardSpeed > 29.5 && state.backwardSpeed <= 30.0) {
      assert.equal(state.frenzyMode, false);
      saw30Off = true;
    }
    if (state.backwardSpeed > 30.0 && !sawActivation) {
      assert.equal(state.frenzyMode, true);
      sawActivation = true;
      break;
    }
  }
  assert.equal(saw20Off, true);
  assert.equal(sawActivation, true);
  // Note: discrete steps might jump past 30.000 directly from ~29.9 to ~30.3; test exact 30.0 boundary explicitly too
  state.vx = 0;
  state.vz = 30.0; // backward speed exact 30 when yaw = 0 (forward = -Z)
  state = stepVehiclePhysics(
    state,
    { ...FLAT_INPUT, reverse: false },
    track,
    PHYSICS_CONSTANTS.FIXED_DT,
    flatAsphalt
  );
  assert.equal(state.frenzyMode, false);

  // 2. Verify exact 2x normal forward acceleration while Frenzy Mode is active, and uncapped speed > 100, 200, 500
  state.vx = 0;
  state.vz = 31.0;
  const beforeFrenzyTick = stepVehiclePhysics(
    state,
    reverseInput,
    track,
    PHYSICS_CONSTANTS.FIXED_DT,
    flatAsphalt
  );
  const deltaV = beforeFrenzyTick.backwardSpeed - 31.0;
  const expectedDeltaV =
    2.0 * PHYSICS_CONSTANTS.NORMAL_FORWARD_ACCEL * PHYSICS_CONSTANTS.FIXED_DT;
  assert.ok(
    Math.abs(deltaV - expectedDeltaV) < 1e-6,
    `Expected deltaV ${expectedDeltaV}, got ${deltaV}`
  );
  assert.equal(beforeFrenzyTick.frenzyMode, true);

  let s = beforeFrenzyTick;
  for (let i = 0; i < 1500; i++) {
    s = stepVehiclePhysics(
      s,
      reverseInput,
      track,
      PHYSICS_CONSTANTS.FIXED_DT,
      flatAsphalt
    );
  }
  assert.ok(
    s.backwardSpeed > 500,
    `Expected backwardSpeed > 500 without cap, got ${s.backwardSpeed}`
  );
  assert.equal(s.frenzyMode, true);
  assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z));

  // 3. Release reverse at high speed (>500): Frenzy immediately OFF, momentum preserved
  const speedBeforeRelease = s.backwardSpeed;
  s = stepVehiclePhysics(
    s,
    FLAT_INPUT,
    track,
    PHYSICS_CONSTANTS.FIXED_DT,
    flatAsphalt
  );
  assert.equal(s.frenzyMode, false);
  assert.ok(
    s.backwardSpeed > speedBeforeRelease - 5,
    'Momentum must be preserved when Frenzy turns off'
  );

  // 4. Press reverse again while still > 30: Frenzy immediately reactivates
  s = stepVehiclePhysics(
    s,
    reverseInput,
    track,
    PHYSICS_CONSTANTS.FIXED_DT,
    flatAsphalt
  );
  assert.equal(s.frenzyMode, true);

  // 5. Coast down to <= 30 while holding reverse at 30 or below -> OFF
  s.vx = 0;
  s.vz = 29.0;
  s = stepVehiclePhysics(
    s,
    reverseInput,
    track,
    PHYSICS_CONSTANTS.FIXED_DT,
    flatAsphalt
  );
  assert.ok(s.backwardSpeed <= 30);
  assert.equal(s.frenzyMode, false);
  // Check saw30Off variable usage to keep lint clean
  assert.equal(typeof saw30Off, 'boolean');
});

test('Forward acceleration approaches normal max forward speed and surfaces affect grip', () => {
  const track = generateTrack('UNIT-TEST-SURF', 'seeded');
  const throttleInput: ControlInput = { ...FLAT_INPUT, throttle: true };

  // Forward acceleration on asphalt
  let s = createInitialVehicleState(track);
  s.x = 0;
  s.y = 0;
  s.z = 0;
  s.yaw = 0;
  const flatAsphalt = makeFlatSampler('asphalt');
  for (let i = 0; i < 600; i++) {
    s = stepVehiclePhysics(s, throttleInput, track, PHYSICS_CONSTANTS.FIXED_DT, flatAsphalt);
  }
  assert.ok(s.forwardSpeed > 75 && s.forwardSpeed <= PHYSICS_CONSTANTS.NORMAL_MAX_FORWARD_SPEED + 0.5);

  // Lateral grip comparison: Asphalt vs Ice under steering at speed 50
  const steerAt50 = (surface: SurfaceType) => {
    let car = createInitialVehicleState(track);
    car.x = 0;
    car.y = 0;
    car.z = 0;
    car.yaw = 0;
    car.vz = -50;
    const sampler = makeFlatSampler(surface);
    const turnInput: ControlInput = { ...FLAT_INPUT, throttle: true, left: true };
    for (let i = 0; i < 45; i++) {
      car = stepVehiclePhysics(car, turnInput, track, PHYSICS_CONSTANTS.FIXED_DT, sampler);
    }
    return car;
  };

  const asphaltCar = steerAt50('asphalt');
  const iceCar = steerAt50('ice');
  // Ice has much less grip / slower turning than asphalt
  assert.ok(Math.abs(asphaltCar.yaw) > Math.abs(iceCar.yaw));
});

test('Handbrake reduces lateral grip and preserves momentum while drifting', () => {
  const track = generateTrack('UNIT-TEST-DRIFT', 'seeded');
  const sampler = makeFlatSampler('asphalt');
  const runTurn = (handbrake: boolean) => {
    let car = createInitialVehicleState(track);
    car.x = 0;
    car.y = 0;
    car.z = 0;
    car.yaw = 0;
    car.vz = -55;
    const inp: ControlInput = { ...FLAT_INPUT, throttle: true, left: true, handbrake };
    for (let i = 0; i < 25; i++) {
      car = stepVehiclePhysics(car, inp, track, PHYSICS_CONSTANTS.FIXED_DT, sampler);
    }
    return car;
  };

  const normalTurn = runTurn(false);
  const driftTurn = runTurn(true);
  assert.ok(Math.abs(driftTurn.lateralSpeed) > Math.abs(normalTurn.lateralSpeed));
  assert.ok(driftTurn.totalSpeed > 35);
});

test('Ramp launch boosts speed, launches airborne, and landing preserves horizontal momentum', () => {
  const track = generateTrack('UNIT-TEST-RAMP', 'seeded');
  let car = createInitialVehicleState(track);
  car.x = 0;
  car.y = 0;
  car.z = 0;
  car.yaw = 0;
  car.vz = -50;

  const lipSampler = makeFlatSampler('asphalt', true);
  car = stepVehiclePhysics(
    car,
    { ...FLAT_INPUT, throttle: true },
    track,
    PHYSICS_CONSTANTS.FIXED_DT,
    lipSampler
  );
  assert.equal(car.grounded, false);
  assert.ok(car.vy > 10);
  const launchedHoriz = Math.hypot(car.vx, car.vz);
  assert.ok(launchedHoriz > 55, 'Ramp should boost horizontal speed');

  // Step until landing on flat ground
  const flatSampler = makeFlatSampler('asphalt', false);
  for (let i = 0; i < 180 && !car.grounded; i++) {
    car = stepVehiclePhysics(car, FLAT_INPUT, track, PHYSICS_CONSTANTS.FIXED_DT, flatSampler);
  }
  assert.equal(car.grounded, true);
  assert.ok(
    Math.hypot(car.vx, car.vz) > launchedHoriz * 0.9,
    'Landing must preserve horizontal momentum'
  );
});

test('Race session checkpoints, recovery clears Frenzy Mode, and ghost playback interpolates', () => {
  const track = generateTrack('UNIT-TEST-SESSION', 'seeded');
  const session = createRaceSession(track);
  let prev = createInitialVehicleState(track);
  let cur = { ...prev };

  // Simulate passing each checkpoint in order
  for (let i = 0; i < track.checkpoints.length; i++) {
    const cp = track.checkpoints[i];
    prev = {
      ...cur,
      x: cp.x - cp.tx * 2,
      y: cp.y,
      z: cp.z - cp.tz * 2,
    };
    cur = {
      ...cur,
      x: cp.x + cp.tx * 2,
      y: cp.y,
      z: cp.z + cp.tz * 2,
      frenzyMode: i === 0,
      backwardSpeed: i === 0 ? 45 : 0,
    };
    const res = updateRaceSession(session, track, prev, cur, 0.1);
    assert.equal(res.checkpointPassed, i);
  }

  // Test recovery while Frenzy Mode was active
  const recovered = recoverToCheckpoint(session, track);
  assert.equal(recovered.frenzyMode, false);
  assert.equal(recovered.backwardSpeed, 0);
  assert.equal(recovered.totalSpeed, 0);

  // Cross finish gate
  const fin = track.finishGate;
  prev = { ...cur, x: fin.x - fin.tx * 2, y: fin.y, z: fin.z - fin.tz * 2 };
  cur = { ...cur, x: fin.x + fin.tx * 2, y: fin.y, z: fin.z + fin.tz * 2 };
  const finRes = updateRaceSession(session, track, prev, cur, 0.1);
  assert.equal(finRes.finished, true);
  assert.equal(session.status, 'finished');

  // Ghost interpolation
  const ghost = {
    seed: track.seed,
    timeMs: session.elapsedMs,
    carColor: '#EF4444',
    createdAt: new Date().toISOString(),
    frames: session.recordedFrames,
  };
  const mid = sampleGhostAtTime(ghost, (session.elapsedMs / 1000) * 0.5);
  assert.ok(mid !== null);
});

test('Air control: W tips forward (nose down) and S tips backward (nose up)', () => {
  const track = generateTrack('UNIT-TEST-AIR', 'seeded');
  const flatAsphalt = makeFlatSampler('asphalt');

  const runAirPitch = (throttle: boolean, reverse: boolean) => {
    let car = createInitialVehicleState(track);
    car.x = 0;
    car.y = 40;
    car.z = 0;
    car.yaw = 0;
    car.vy = 12;
    car.vz = -45;
    car.grounded = false;
    const inp: ControlInput = { ...FLAT_INPUT, throttle, reverse };
    for (let i = 0; i < 30; i++) {
      car = stepVehiclePhysics(car, inp, track, PHYSICS_CONSTANTS.FIXED_DT, flatAsphalt);
    }
    return car;
  };

  const noseDown = runAirPitch(true, false);
  const noseUp = runAirPitch(false, true);
  assert.equal(noseDown.grounded, false);
  assert.ok(noseDown.pitch < -0.25, `W should pitch nose down (< -0.25), got ${noseDown.pitch}`);
  assert.ok(noseUp.pitch > 0.25, `S should pitch nose up (> 0.25), got ${noseUp.pitch}`);

  // Landing upside down from excessive air flip triggers tippedOver, and checkpoint recovery resets it
  let flipped = createInitialVehicleState(track);
  flipped.x = 0;
  flipped.y = 1.0;
  flipped.z = 0;
  flipped.vy = -15;
  flipped.vz = -30;
  flipped.pitch = 2.8;
  flipped.grounded = false;
  for (let i = 0; i < 30 && !flipped.grounded; i++) {
    flipped = stepVehiclePhysics(flipped, FLAT_INPUT, track, PHYSICS_CONSTANTS.FIXED_DT, flatAsphalt);
  }
  assert.equal(flipped.grounded, true);
  assert.equal(flipped.tippedOver, true);

  const session = createRaceSession(track);
  const recovered = recoverToCheckpoint(session, track);
  assert.equal(recovered.tippedOver, false);
  assert.equal(recovered.pitch, 0);
  assert.equal(recovered.roll, 0);
});

test('Emergent tip-over occurs from high speed + sustained turn, not moderate speed or low-grip slides', () => {
  const track = generateTrack('UNIT-TEST-TIPOVER', 'seeded');
  const flatAsphalt = makeFlatSampler('asphalt');
  const flatIce = makeFlatSampler('ice');

  // 1. High speed + sustained turn on asphalt builds lateral roll past balance point -> tips over
  let fastCar = createInitialVehicleState(track);
  fastCar.x = 0;
  fastCar.y = 0;
  fastCar.z = 0;
  fastCar.yaw = 0;
  fastCar.vz = -84;
  for (let i = 0; i < 240 && !fastCar.tippedOver; i++) {
    fastCar = stepVehiclePhysics(
      fastCar,
      { ...FLAT_INPUT, throttle: true, left: true },
      track,
      PHYSICS_CONSTANTS.FIXED_DT,
      flatAsphalt
    );
  }
  assert.equal(fastCar.tippedOver, true, 'High speed + sustained sharp turn on high-grip asphalt should tip over');

  // 2. Moderate speed + turn leans without tipping and recovers upright when straightening
  let modCar = createInitialVehicleState(track);
  modCar.x = 0;
  modCar.y = 0;
  modCar.z = 0;
  modCar.yaw = 0;
  modCar.vz = -52;
  for (let i = 0; i < 90; i++) {
    modCar = stepVehiclePhysics(
      modCar,
      { ...FLAT_INPUT, left: true },
      track,
      PHYSICS_CONSTANTS.FIXED_DT,
      flatAsphalt
    );
  }
  assert.equal(modCar.tippedOver, false);
  assert.ok(Math.abs(modCar.roll) > 0.15, 'Should exhibit physical body roll during cornering');
  for (let i = 0; i < 90; i++) {
    modCar = stepVehiclePhysics(modCar, FLAT_INPUT, track, PHYSICS_CONSTANTS.FIXED_DT, flatAsphalt);
  }
  assert.ok(Math.abs(modCar.roll) < 0.08, 'Should return upright after straightening out');

  // 3. Low grip (Ice) or Handbrake slide at high speed loses lateral grip instead of tipping over
  let iceCar = createInitialVehicleState(track);
  iceCar.x = 0;
  iceCar.y = 0;
  iceCar.z = 0;
  iceCar.yaw = 0;
  iceCar.vz = -84;
  for (let i = 0; i < 180; i++) {
    iceCar = stepVehiclePhysics(
      iceCar,
      { ...FLAT_INPUT, throttle: true, left: true },
      track,
      PHYSICS_CONSTANTS.FIXED_DT,
      flatIce
    );
  }
  assert.equal(iceCar.tippedOver, false, 'Low-grip ice should slide rather than grip-roll');
});

test('Automatic 7-speed transmission climbs gears 1..7 with upshift boost and smooth acceleration', () => {
  const track = generateTrack('UNIT-TEST-GEARS', 'seeded');
  const flatAsphalt = makeFlatSampler('asphalt');
  let car = createInitialVehicleState(track);
  car.x = 0;
  car.y = 0;
  car.z = 0;
  car.yaw = 0;

  const throttleInput: ControlInput = { ...FLAT_INPUT, throttle: true };
  const gearsSeen = new Set<number>([car.gear]);
  const boostOnClimb: number[] = [];

  // After 0.5s (30 ticks), acceleration should be smooth and controlled (< 12 u/s)
  for (let i = 0; i < 480; i++) {
    const prev = car;
    car = stepVehiclePhysics(
      prev,
      throttleInput,
      track,
      PHYSICS_CONSTANTS.FIXED_DT,
      flatAsphalt
    );
    if (i === 29) {
      assert.ok(
        car.forwardSpeed < 12,
        `Launch accel should be controlled (<12 u/s at 0.5s), got ${car.forwardSpeed}`
      );
    }
    gearsSeen.add(car.gear);
    if (car.gear > prev.gear) {
      assert.ok(
        car.gearBoostTimer > 0,
        `Gear climb ${prev.gear}->${car.gear} must activate boost timer`
      );
      boostOnClimb.push(car.forwardSpeed - prev.forwardSpeed);
    }
  }

  for (let g = 1; g <= 7; g++) {
    assert.ok(gearsSeen.has(g), `Expected to visit gear ${g}`);
  }
  assert.equal(car.gear, 7);
  assert.equal(boostOnClimb.length, 6, 'Should trigger a boost on all 6 climbs (1->7)');
  for (const surge of boostOnClimb) {
    assert.ok(
      surge >= PHYSICS_CONSTANTS.GEAR_BOOST_IMPULSE && surge <= 5.5,
      `Gear climb impulse should be modest (~+3 impulse, ~+5 total boost), got ${surge}`
    );
  }

  // Also verify high-speed sustained turn tips over on dirt when going fast enough
  const flatDirt = makeFlatSampler('dirt');
  let fastDirtCar = createInitialVehicleState(track);
  fastDirtCar.x = 0;
  fastDirtCar.y = 0;
  fastDirtCar.z = 0;
  fastDirtCar.yaw = 0;
  fastDirtCar.vz = -80;
  for (let i = 0; i < 240 && !fastDirtCar.tippedOver; i++) {
    fastDirtCar = stepVehiclePhysics(
      fastDirtCar,
      { ...FLAT_INPUT, throttle: true, right: true },
      track,
      PHYSICS_CONSTANTS.FIXED_DT,
      flatDirt
    );
  }
  assert.equal(fastDirtCar.tippedOver, true, 'Sustained high-speed turn on dirt should also tip over');

  // Braking slows down and automatically downshifts back toward Gear 1
  const brakeInput: ControlInput = { ...FLAT_INPUT, reverse: true };
  for (let i = 0; i < 240 && car.forwardSpeed > 2; i++) {
    car = stepVehiclePhysics(
      car,
      brakeInput,
      track,
      PHYSICS_CONSTANTS.FIXED_DT,
      flatAsphalt
    );
  }
  assert.equal(car.gear, 1);
});

test('Air control: Left rolls to the left (roll > 0) and Right rolls to the right (roll < 0)', () => {
  const track = generateTrack('UNIT-TEST-AIR-ROLL', 'seeded');
  const flatAsphalt = makeFlatSampler('asphalt');

  const runAirRoll = (left: boolean, right: boolean) => {
    let car = createInitialVehicleState(track);
    car.x = 0;
    car.y = 50;
    car.z = 0;
    car.yaw = 0;
    car.vy = 15;
    car.vz = -45;
    car.grounded = false;
    const inp: ControlInput = { ...FLAT_INPUT, left, right };
    for (let i = 0; i < 30; i++) {
      car = stepVehiclePhysics(car, inp, track, PHYSICS_CONSTANTS.FIXED_DT, flatAsphalt);
    }
    return car;
  };

  const rolledLeft = runAirRoll(true, false);
  const rolledRight = runAirRoll(false, true);
  assert.equal(rolledLeft.grounded, false);
  assert.ok(rolledLeft.roll > 0.3, `Left should roll left (roll > 0.3), got ${rolledLeft.roll}`);
  assert.ok(rolledRight.roll < -0.3, `Right should roll right (roll < -0.3), got ${rolledRight.roll}`);
  assert.ok(Math.abs(rolledLeft.yaw) < 0.01, 'Air roll should not yaw the car');
});

test('Tipped-over vehicle rolls back upright using A (left) or D (right) without checkpoint reset', () => {
  const track = generateTrack('UNIT-TEST-ROLL-OVER', 'seeded');
  const flatAsphalt = makeFlatSampler('asphalt');

  // Car tipped onto right side (roll ~ -PI/2) -> holding A (left) rolls it back upright
  let sideCar = createInitialVehicleState(track);
  sideCar.x = 0;
  sideCar.y = 0;
  sideCar.z = 0;
  sideCar.roll = -1.6;
  sideCar.tippedOver = true;

  for (let i = 0; i < 90 && sideCar.tippedOver; i++) {
    sideCar = stepVehiclePhysics(
      sideCar,
      { ...FLAT_INPUT, left: true },
      track,
      PHYSICS_CONSTANTS.FIXED_DT,
      flatAsphalt
    );
  }
  assert.equal(sideCar.tippedOver, false, 'Holding A on right side should roll vehicle back upright');

  // Car upside down on roof (roll ~ PI) -> holding D (right) rolls it right back onto wheels
  let roofCar = createInitialVehicleState(track);
  roofCar.x = 0;
  roofCar.y = 0;
  roofCar.z = 0;
  roofCar.roll = Math.PI - 0.1;
  roofCar.tippedOver = true;

  for (let i = 0; i < 120 && roofCar.tippedOver; i++) {
    roofCar = stepVehiclePhysics(
      roofCar,
      { ...FLAT_INPUT, right: true },
      track,
      PHYSICS_CONSTANTS.FIXED_DT,
      flatAsphalt
    );
  }
  assert.equal(roofCar.tippedOver, false, 'Holding D on roof should roll vehicle back onto its wheels');

  // Staying tipped with roll momentum continues rolling freely without snapping to 90 or 180 deg
  let freeRoll = createInitialVehicleState(track);
  freeRoll.x = 0;
  freeRoll.y = 0;
  freeRoll.z = 0;
  freeRoll.vz = -40;
  freeRoll.roll = -1.6;
  freeRoll.angularVelZ = -5.0;
  freeRoll.tippedOver = true;
  for (let i = 0; i < 20; i++) {
    freeRoll = stepVehiclePhysics(freeRoll, FLAT_INPUT, track, PHYSICS_CONSTANTS.FIXED_DT, flatAsphalt);
  }
  assert.ok(freeRoll.angularVelZ < -1.0, 'Should continue rolling with angular momentum rather than snapping to -PI/2');
});

test('Landing not on wheels gives a gentle non-aggressive bounce, while wheel landings stick smoothly', () => {
  const track = generateTrack('UNIT-TEST-BOUNCE', 'seeded');
  const flatAsphalt = makeFlatSampler('asphalt');

  // 1. Landing upside down (on roof) at vy = -18 -> gentle bounce (0 < vy <= 8.5)
  let roofDrop = createInitialVehicleState(track);
  roofDrop.x = 0;
  roofDrop.y = 0.2;
  roofDrop.z = 0;
  roofDrop.vy = -18;
  roofDrop.vz = -20;
  roofDrop.roll = Math.PI;
  roofDrop.grounded = false;

  roofDrop = stepVehiclePhysics(
    roofDrop,
    FLAT_INPUT,
    track,
    PHYSICS_CONSTANTS.FIXED_DT,
    flatAsphalt
  );
  assert.equal(roofDrop.grounded, false, 'Roof impact should bounce off the ground');
  assert.ok(
    roofDrop.vy > 2 && roofDrop.vy <= PHYSICS_CONSTANTS.OFF_WHEEL_BOUNCE_MAX_VY,
    `Bounce vy should be gentle (2..8.5), got ${roofDrop.vy}`
  );
  const postBounceHoriz = Math.hypot(roofDrop.vx, roofDrop.vz);
  assert.ok(
    postBounceHoriz > 22 && postBounceHoriz < 27,
    `Bounce should add a small speed boost from 20 -> ~24.5, got ${postBounceHoriz}`
  );
  assert.equal(roofDrop.tippedOver, true);

  // Settles after 1-2 gentle hops within ~1s
  for (let i = 0; i < 60 && !roofDrop.grounded; i++) {
    roofDrop = stepVehiclePhysics(roofDrop, FLAT_INPUT, track, PHYSICS_CONSTANTS.FIXED_DT, flatAsphalt);
  }
  assert.equal(roofDrop.grounded, true, 'Should settle cleanly after gentle bounce');

  // 2. Landing upright on wheels at vy = -18 -> sticks cleanly with zero bounce
  let wheelDrop = createInitialVehicleState(track);
  wheelDrop.x = 0;
  wheelDrop.y = 0.2;
  wheelDrop.z = 0;
  wheelDrop.vy = -18;
  wheelDrop.vz = -20;
  wheelDrop.roll = 0;
  wheelDrop.pitch = 0;
  wheelDrop.grounded = false;

  wheelDrop = stepVehiclePhysics(
    wheelDrop,
    FLAT_INPUT,
    track,
    PHYSICS_CONSTANTS.FIXED_DT,
    flatAsphalt
  );
  assert.equal(wheelDrop.grounded, true);
  assert.equal(wheelDrop.vy, 0);
  assert.equal(wheelDrop.tippedOver, false);
});

test('Pre-race countdown progresses 3 -> 2 -> 1 -> GO -> null cleanly', () => {
  let cd = createCountdownState();
  assert.equal(cd.active, true);
  assert.equal(cd.phase, 3);
  assert.equal(cd.remainingMs, COUNTDOWN_CONSTANTS.TOTAL_MS);

  // Advance across step 3 -> 2
  let step = stepCountdown(cd, COUNTDOWN_CONSTANTS.STEP_MS);
  cd = step.state;
  assert.equal(cd.active, true);
  assert.equal(cd.phase, 2);
  assert.equal(step.changedPhase, 2);

  // Advance across step 2 -> 1
  step = stepCountdown(cd, COUNTDOWN_CONSTANTS.STEP_MS);
  cd = step.state;
  assert.equal(cd.active, true);
  assert.equal(cd.phase, 1);
  assert.equal(step.changedPhase, 1);

  // Advance across step 1 -> GO (race immediately unblocked)
  step = stepCountdown(cd, COUNTDOWN_CONSTANTS.STEP_MS);
  cd = step.state;
  assert.equal(cd.active, false);
  assert.equal(cd.phase, 'GO');
  assert.equal(step.changedPhase, 'GO');

  // Advance past GO banner duration -> hidden (null)
  step = stepCountdown(cd, COUNTDOWN_CONSTANTS.GO_BANNER_MS + 10);
  cd = step.state;
  assert.equal(cd.active, false);
  assert.equal(cd.phase, null);
  assert.equal(step.changedPhase, null);
});

test('Acceleration is 1.5x slower and flat driving unlocks pitch/roll orientation with wobbly suspension', () => {
  assert.ok(Math.abs(PHYSICS_CONSTANTS.NORMAL_FORWARD_ACCEL - 15.5 / 1.5) < 1e-6);
  assert.ok(Math.abs(PHYSICS_CONSTANTS.NORMAL_BACKWARD_ACCEL - 12.5 / 1.5) < 1e-6);

  const track = generateTrack('UNIT-TEST-WOBBLE', 'seeded');
  const flatAsphalt = makeFlatSampler('asphalt');

  // 1. Flat driving does not snap/lock a tilted pitch straight to 0; it wobbles through equilibrium
  let tilted = createInitialVehicleState(track);
  tilted.x = 0;
  tilted.y = 0;
  tilted.z = 0;
  tilted.yaw = 0;
  tilted.pitch = 0.35;
  tilted.vz = -40;

  let sawNegativeOvershoot = false;
  for (let i = 0; i < 60; i++) {
    tilted = stepVehiclePhysics(
      tilted,
      FLAT_INPUT,
      track,
      PHYSICS_CONSTANTS.FIXED_DT,
      flatAsphalt
    );
    if (tilted.pitch < -0.04) {
      sawNegativeOvershoot = true;
    }
  }
  assert.equal(
    sawNegativeOvershoot,
    true,
    'Unlocked flat suspension should overshoot and wobble rather than locking pitch to 0'
  );

  // 2. Throttle squats rear (+pitch) and braking dives nose (-pitch) on flat ground
  let accelCar = createInitialVehicleState(track);
  accelCar.x = 0;
  accelCar.y = 0;
  accelCar.z = 0;
  accelCar.yaw = 0;
  for (let i = 0; i < 15; i++) {
    accelCar = stepVehiclePhysics(
      accelCar,
      { ...FLAT_INPUT, throttle: true },
      track,
      PHYSICS_CONSTANTS.FIXED_DT,
      flatAsphalt
    );
  }
  assert.ok(accelCar.pitch > 0.01, `Throttle should squat nose up (> 0.01), got ${accelCar.pitch}`);

  let brakeCar = createInitialVehicleState(track);
  brakeCar.x = 0;
  brakeCar.y = 0;
  brakeCar.z = 0;
  brakeCar.yaw = 0;
  brakeCar.vz = -50;
  for (let i = 0; i < 12; i++) {
    brakeCar = stepVehiclePhysics(
      brakeCar,
      { ...FLAT_INPUT, reverse: true },
      track,
      PHYSICS_CONSTANTS.FIXED_DT,
      flatAsphalt
    );
  }
  assert.ok(brakeCar.pitch < -0.05, `Braking should dive nose down (< -0.05), got ${brakeCar.pitch}`);
});

test('Ghost input bitmask encoding, session recording, and replay sampling (recorded & inferred)', () => {
  const combos: ControlInput[] = [
    { throttle: false, reverse: false, left: false, right: false, handbrake: false },
    { throttle: true, reverse: false, left: true, right: false, handbrake: false },
    { throttle: false, reverse: true, left: false, right: true, handbrake: true },
    { throttle: true, reverse: true, left: true, right: true, handbrake: true },
  ];
  for (const inp of combos) {
    const mask = encodeControlInput(inp);
    assert.ok(mask >= 0 && mask <= 31);
    assert.deepEqual(decodeControlInput(mask), inp);
  }

  // Record a few session ticks with W + A + Space held
  const track = generateTrack('UNIT-TEST-REPLAY', 'seeded');
  const session = createRaceSession(track);
  let prev = createInitialVehicleState(track);
  const activeInput: ControlInput = {
    throttle: true,
    reverse: false,
    left: true,
    right: false,
    handbrake: true,
  };
  for (let i = 0; i < 6; i++) {
    const next = stepVehiclePhysics(
      prev,
      activeInput,
      track,
      PHYSICS_CONSTANTS.FIXED_DT
    );
    updateRaceSession(session, track, prev, next, PHYSICS_CONSTANTS.FIXED_DT, activeInput);
    prev = next;
  }
  assert.ok(session.recordedFrames.length >= 1);
  assert.equal(session.recordedFrames[0].keys, encodeControlInput(activeInput));

  const recordedSample = sampleGhostReplay(
    {
      seed: track.seed,
      timeMs: 1000,
      carColor: '#EF4444',
      createdAt: '2026-12-08T00:00:00.000Z',
      frames: [
        {
          t: 0,
          x: 0,
          y: 0,
          z: 0,
          yaw: 0,
          pitch: 0,
          roll: 0,
          steerAngle: -0.4,
          frenzyMode: false,
          keys: encodeControlInput(activeInput),
        },
        {
          t: 0.5,
          x: 0,
          y: 0,
          z: -10,
          yaw: 0.2,
          pitch: 0,
          roll: 0,
          steerAngle: -0.4,
          frenzyMode: false,
          keys: encodeControlInput(activeInput),
        },
      ],
    },
    0.2
  );
  assert.ok(recordedSample !== null);
  assert.equal(recordedSample.inputSource, 'recorded');
  assert.deepEqual(recordedSample.input, activeInput);

  // Legacy ghost without recorded keys falls back cleanly to kinematic inference
  const legacySample = sampleGhostReplay(
    {
      seed: track.seed,
      timeMs: 1000,
      carColor: '#06B6D4',
      createdAt: '2026-12-08T00:00:00.000Z',
      frames: [
        {
          t: 0,
          x: 0,
          y: 0,
          z: 0,
          yaw: 0,
          pitch: 0,
          roll: 0,
          steerAngle: 0.35,
          frenzyMode: false,
        },
        {
          t: 0.5,
          x: 0,
          y: 0,
          z: 20,
          yaw: 0,
          pitch: 0,
          roll: 0,
          steerAngle: 0.35,
          frenzyMode: true,
        },
      ],
    },
    0.25
  );
  assert.ok(legacySample !== null);
  assert.equal(legacySample.inputSource, 'inferred');
  assert.equal(legacySample.input.reverse, true);
  assert.equal(legacySample.input.right, true);
  assert.equal(legacySample.input.left, false);
});






