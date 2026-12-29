import test from 'node:test';
import assert from 'node:assert/strict';
import {
  START_LINE_S,
  TRACK_CHECKPOINTS_S,
  TRACK_TOTAL_LENGTH,
  deltaS,
  projectOntoTrack,
  sampleTrack,
  trackPointToWorld,
} from './trackMath';
import {
  IDLE_RPM,
  MAX_GEAR,
  computePlayerPosition,
  computeRpmForSpeed,
  createInitialRivals,
  createInitialVehicle,
  isWrongWay,
  stepRival,
  stepVehicle,
} from './physics';
import { InputState } from './types';

function neutralInput(): InputState {
  return {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    boost: false,
    shiftUpQueued: false,
    shiftDownQueued: false,
  };
}

test('track spline forms a smooth closed loop with valid unit vectors', () => {
  assert.ok(TRACK_TOTAL_LENGTH > 2400 && TRACK_TOTAL_LENGTH < 5000, `Unexpected length ${TRACK_TOTAL_LENGTH}`);
  const s0 = sampleTrack(0);
  const s1 = sampleTrack(1);
  assert.ok(Math.hypot(s0.x - s1.x, s0.y - s1.y, s0.z - s1.z) < 0.01);
  const mid = sampleTrack(0.37);
  assert.ok(Math.abs(Math.hypot(mid.tx, mid.ty, mid.tz) - 1) < 1e-4);
  assert.ok(Math.abs(Math.hypot(mid.rx, mid.rz) - 1) < 1e-4);
});

test('track projection recovers lateral offset accurately', () => {
  const pt = trackPointToWorld(0.22, 4.25);
  const proj = projectOntoTrack(pt.x, pt.z, 0.21);
  assert.ok(Math.abs(deltaS(0.22, proj.s)) < 0.005);
  assert.ok(Math.abs(proj.lateralOffset - 4.25) < 0.25);
});

test('vehicle accelerates, upshifts automatically, and stays bounded by guardrail', () => {
  const v = createInitialVehicle();
  const gas = { ...neutralInput(), throttle: 1 };
  for (let i = 0; i < 95; i++) {
    stepVehicle(v, gas, 0.03, true);
  }
  assert.ok(v.speed > 45, `Expected high speed, got ${v.speed}`);
  assert.ok(v.gear >= 3 && v.gear <= MAX_GEAR, `Expected gear >=3, got ${v.gear}`);
  assert.ok(v.rpm > IDLE_RPM);
  assert.ok(Math.abs(v.lateralOffset) <= sampleTrack(v.trackS).halfWidth + 0.6);

  // Confirm right steering turns clockwise (heading decreases looking from above)
  const hBefore = v.heading;
  stepVehicle(v, { ...gas, steer: 1 }, 0.03, true);
  assert.ok(v.heading < hBefore, 'Expected right steering to decrease heading');
});

test('hard braking from high speed heats carbon-ceramic rotors', () => {
  const v = createInitialVehicle();
  v.speed = 65;
  v.vx = Math.sin(v.heading) * 65;
  v.vz = Math.cos(v.heading) * 65;
  const brakeInput = { ...neutralInput(), brake: 1 };
  for (let i = 0; i < 20; i++) {
    stepVehicle(v, brakeInput, 0.04, true);
  }
  assert.ok(v.brakeGlow > 0.35, `Expected brake glow > 0.35, got ${v.brakeGlow}`);
  assert.ok(v.speed < 50);
});

test('handbrake cornering induces measurable drift slip angle', () => {
  const v = createInitialVehicle();
  v.speed = 32;
  v.vx = Math.sin(v.heading) * 32;
  v.vz = Math.cos(v.heading) * 32;
  const driftInput = { ...neutralInput(), throttle: 0.8, steer: 1, handbrake: true };
  for (let i = 0; i < 25; i++) {
    stepVehicle(v, driftInput, 0.025, true);
  }
  assert.ok(Math.abs(v.slipAngle) > 0.1, `Expected slipAngle > 0.1, got ${v.slipAngle}`);
});

test('manual gear shifting overrides automatic gearbox', () => {
  const v = createInitialVehicle();
  v.speed = 25;
  v.vx = Math.sin(v.heading) * 25;
  v.vz = Math.cos(v.heading) * 25;
  stepVehicle(v, { ...neutralInput(), throttle: 0.5, shiftUpQueued: true }, 0.02, true);
  assert.equal(v.autoGearbox, false);
  assert.equal(v.gear, 2);
});

test('lap completion requires checkpoints before crossing start/finish', () => {
  const v = createInitialVehicle(2);
  // Crossing start without checkpoints should not increment lap
  v.trackS = START_LINE_S - 0.005;
  const after = trackPointToWorld(START_LINE_S + 0.005, 0);
  v.x = after.x;
  v.z = after.z;
  stepVehicle(v, neutralInput(), 0.016, true);
  assert.equal(v.lap, 1);

  // Now simulate hitting all checkpoints then crossing start
  v.checkpointMask = (1 << TRACK_CHECKPOINTS_S.length) - 1;
  const before = trackPointToWorld(START_LINE_S - 0.004, 0);
  v.x = before.x;
  v.z = before.z;
  v.trackS = START_LINE_S - 0.004;
  v.vx = 0;
  v.vz = 0;
  v.speed = 30;
  const crossed = trackPointToWorld(START_LINE_S + 0.004, 0);
  v.x = crossed.x;
  v.z = crossed.z;
  // Direct forward motion over line
  v.vx = Math.sin(v.heading) * 30;
  v.vz = Math.cos(v.heading) * 30;
  stepVehicle(v, { ...neutralInput(), throttle: 1 }, 0.02, true);
  assert.equal(v.lap, 2);
});

test('rivals advance smoothly and position ranking updates', () => {
  const v = createInitialVehicle();
  const rivals = createInitialRivals();
  assert.equal(computePlayerPosition(v, rivals), 4);
  for (let i = 0; i < 60; i++) {
    stepRival(rivals[0], 0.03, true, i * 0.03);
    stepRival(rivals[1], 0.03, true, i * 0.03);
    stepRival(rivals[2], 0.03, true, i * 0.03);
  }
  assert.ok(rivals[0].speed > 10);
  const pos = computePlayerPosition(v, rivals);
  assert.equal(pos, 4);

  // Moving ahead of all rivals puts player in POS 1
  v.trackS = START_LINE_S + 0.08;
  assert.equal(computePlayerPosition(v, rivals), 1);

  assert.equal(isWrongWay(v), false);
  assert.ok(computeRpmForSpeed(50, 4) > IDLE_RPM);
});
