import {
  InputState,
  RaceResult,
  RivalState,
  SavedRecords,
  VehicleState,
} from './types';
import {
  START_LINE_S,
  TRACK_BOOST_PADS_S,
  TRACK_CHECKPOINTS_S,
  TRACK_TOTAL_LENGTH,
  deltaS,
  projectOntoTrack,
  sampleTrack,
  trackHeadingAt,
  trackPointToWorld,
  wrapS,
} from './trackMath';

export const REDLINE_RPM = 9200;
export const IDLE_RPM = 1050;
export const TOTAL_LAPS = 3;
export const MAX_GEAR = 7;

// Speed ceilings (m/s) for each gear (1..7) — flat-plane V10 gearing (~345 km/h top)
const GEAR_MAX_SPEED_MS = [0, 21.5, 32.5, 44.5, 57.5, 70.5, 83.5, 96.5];
const GEAR_ACCEL_MULT = [0, 2.35, 1.82, 1.44, 1.15, 0.94, 0.78, 0.64];

const STORAGE_KEY = 'riva_corsa_records_v1';

export function createInitialVehicle(totalLaps = TOTAL_LAPS): VehicleState {
  const startOffset = -2.9;
  const startS = wrapS(START_LINE_S - 0.0036);
  const pos = trackPointToWorld(startS, startOffset);
  const heading = trackHeadingAt(startS);

  return {
    x: pos.x,
    y: pos.y,
    z: pos.z,
    heading,
    speed: 0,
    vx: 0,
    vz: 0,
    lateralSpeed: 0,
    yawRate: 0,
    steerAngle: 0,
    rpm: IDLE_RPM,
    gear: 1,
    autoGearbox: true,
    shiftTimer: 0,
    lastShiftDir: 0,
    turboBoost: 0,
    blowOffPulse: 0,
    backfirePulse: 0,
    nitro: 100,
    boosting: false,
    brakeGlow: 0,
    slipAngle: 0,
    drifting: false,
    driftScoreCurrent: 0,
    driftScoreTotal: 0,
    bestDrift: 0,
    wheelSpin: 0,
    pitch: 0,
    roll: 0,
    suspensionBump: 0,
    trackS: startS,
    lateralOffset: startOffset,
    lap: 1,
    totalLaps,
    checkpointMask: 0,
    lapTimeMs: 0,
    bestLapMs: null,
    totalTimeMs: 0,
    topSpeedKmh: 0,
    offTrack: false,
    wallHitImpulse: 0,
    finished: false,
  };
}

export function createInitialRivals(): RivalState[] {
  const specs = [
    { id: 'rival_1', name: 'Argento GT', colorHex: '#bfc8d2', caliperHex: '#d92b2b', offset: 2.9, sOff: -0.0014, baseSpeed: 64 },
    { id: 'rival_2', name: 'Blu Corsa', colorHex: '#153a72', caliperHex: '#f59e0b', offset: -2.9, sOff: -0.0005, baseSpeed: 69 },
    { id: 'rival_3', name: 'Verde Pino', colorHex: '#144232', caliperHex: '#e2b546', offset: 2.9, sOff: 0.0016, baseSpeed: 73 },
  ];

  return specs.map((sp) => {
    const startS = wrapS(START_LINE_S + sp.sOff);
    const p = trackPointToWorld(startS, sp.offset);
    return {
      id: sp.id,
      name: sp.name,
      colorHex: sp.colorHex,
      caliperHex: sp.caliperHex,
      trackS: startS,
      lateralOffset: sp.offset,
      targetOffset: sp.offset,
      speed: 0,
      baseSpeed: sp.baseSpeed,
      x: p.x,
      y: p.y,
      z: p.z,
      heading: trackHeadingAt(startS),
      wheelSpin: 0,
      lap: 1,
      progress: 1 + deltaS(START_LINE_S, startS),
      steerAngle: 0,
      brakeGlow: 0,
    };
  });
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * Normalizes angle difference into [-PI, PI].
 */
export function wrapAngle(a: number): number {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

/**
 * Computes engine RPM from current wheel speed and gear.
 */
export function computeRpmForSpeed(speedAbs: number, gear: number): number {
  const g = clamp(Math.abs(gear), 1, MAX_GEAR);
  const maxSpd = GEAR_MAX_SPEED_MS[g];
  const prevSpd = g === 1 ? 0 : GEAR_MAX_SPEED_MS[g - 1] * 0.62;
  const span = Math.max(1, maxSpd - prevSpd);
  const ratio = clamp((speedAbs - prevSpd * 0.35) / (span + prevSpd * 0.65), 0, 1.04);
  return clamp(IDLE_RPM + ratio * (REDLINE_RPM - IDLE_RPM), IDLE_RPM, REDLINE_RPM);
}

/**
 * Steps the player hypercar physics by clamped dt (in seconds).
 */
export function stepVehicle(
  v: VehicleState,
  input: InputState,
  rawDt: number,
  raceActive: boolean
): VehicleState {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  v.blowOffPulse = Math.max(0, v.blowOffPulse - dt * 4.5);
  v.backfirePulse = Math.max(0, v.backfirePulse - dt * 6.5);
  v.wallHitImpulse = Math.max(0, v.wallHitImpulse - dt * 5.0);
  v.lastShiftDir = 0;

  if (!raceActive || v.finished) {
    // Cooldown idle / revving on start line or post-finish coast
    const revTarget = v.finished ? IDLE_RPM : IDLE_RPM + input.throttle * 6800;
    v.rpm = damp(v.rpm, revTarget, 10, dt);
    v.turboBoost = damp(v.turboBoost, v.finished ? 0 : input.throttle * 0.65, 5, dt);
    v.brakeGlow = damp(v.brakeGlow, 0, 1.2, dt);
    if (v.finished) {
      v.speed = damp(v.speed, 0, 2.2, dt);
      const fwdX = Math.sin(v.heading);
      const fwdZ = Math.cos(v.heading);
      v.x += fwdX * v.speed * dt;
      v.z += fwdZ * v.speed * dt;
      const proj = projectOntoTrack(v.x, v.z, v.trackS);
      v.y = proj.sample.y;
      v.wheelSpin += (v.speed / 0.34) * dt;
    }
    return v;
  }

  v.lapTimeMs += dt * 1000;
  v.totalTimeMs += dt * 1000;

  const prevTurbo = v.turboBoost;
  const prevSpeed = v.speed;
  const throttle = clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);
  const steerInput = clamp(input.steer, -1, 1);

  // Smooth steering rack (speed-sensitive lock so high-speed feels razor precise)
  const speedAbs = Math.abs(v.speed);
  const maxSteerAngle = damp(0.56, 0.24, clamp(speedAbs / 82, 0, 1), 1);
  v.steerAngle = damp(v.steerAngle, -steerInput * maxSteerAngle, 12, dt);

  // Manual / auto gear shifting
  if (v.shiftTimer > 0) {
    v.shiftTimer = Math.max(0, v.shiftTimer - dt);
  }

  if (input.shiftUpQueued && v.gear < MAX_GEAR) {
    v.autoGearbox = false;
    v.gear = Math.max(1, v.gear + 1);
    v.shiftTimer = 0.09;
    v.lastShiftDir = 1;
    v.backfirePulse = 0.85;
  } else if (input.shiftDownQueued && v.gear > -1) {
    v.autoGearbox = false;
    v.gear = v.gear === 1 && speedAbs < 2 ? -1 : Math.max(1, v.gear - 1);
    v.shiftTimer = 0.08;
    v.lastShiftDir = -1;
    v.backfirePulse = 0.9;
  }

  if (v.autoGearbox && v.shiftTimer <= 0) {
    if (v.speed < -0.5 && brake > 0.2) {
      v.gear = -1;
    } else if (v.speed >= -0.5 && v.gear === -1 && throttle > 0.1) {
      v.gear = 1;
    } else if (v.gear >= 1) {
      const targetMax = GEAR_MAX_SPEED_MS[v.gear];
      if (v.gear < MAX_GEAR && v.speed > targetMax * 0.92 && throttle > 0.25) {
        v.gear += 1;
        v.shiftTimer = 0.085;
        v.lastShiftDir = 1;
        if (v.rpm > 7200) v.backfirePulse = 0.95;
      } else if (v.gear > 1 && v.speed < GEAR_MAX_SPEED_MS[v.gear - 1] * 0.72) {
        v.gear -= 1;
        v.shiftTimer = 0.07;
        v.lastShiftDir = -1;
        if (v.speed > 26) v.backfirePulse = 0.75;
      }
    }
  }

  // Nitro boost logic
  const wantsBoost = input.boost && v.nitro > 1.5 && throttle > 0.1 && v.speed > 4;
  v.boosting = wantsBoost;
  if (v.boosting) {
    v.nitro = Math.max(0, v.nitro - dt * 26);
  } else if (v.drifting) {
    v.nitro = Math.min(100, v.nitro + dt * 18);
  } else {
    v.nitro = Math.min(100, v.nitro + dt * 3.5);
  }

  // Boost pad recharge check
  for (const padS of TRACK_BOOST_PADS_S) {
    if (Math.abs(deltaS(v.trackS, padS)) < 0.008 && Math.abs(v.lateralOffset) < 4.0) {
      v.nitro = Math.min(100, v.nitro + dt * 140);
      v.speed = Math.min(99, v.speed + dt * 24);
      v.backfirePulse = Math.max(v.backfirePulse, 0.55);
    }
  }

  // Engine force along heading
  const activeGear = Math.max(1, Math.abs(v.gear));
  const torqueBand = 0.65 + 0.35 * Math.sin(clamp((v.rpm - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM), 0, 1) * Math.PI);
  const shiftCut = v.shiftTimer > 0 && v.lastShiftDir >= 0 ? 0.18 : 1.0;
  const boostMult = v.boosting ? 1.48 : 1.0;
  const surfaceDrag = v.offTrack ? 1.85 : 1.0;

  let forwardAccel = 0;
  if (v.gear === -1) {
    forwardAccel = -brake * 14 + throttle * 18;
  } else {
    forwardAccel = throttle * 22.0 * GEAR_ACCEL_MULT[activeGear] * torqueBand * shiftCut * boostMult;
    if (brake > 0) {
      if (v.speed > 1.2) {
        forwardAccel -= brake * 34.0;
      } else if (throttle < 0.05) {
        v.gear = -1;
        forwardAccel -= brake * 12.0;
      }
    }
  }

  // Aerodynamic drag + rolling resistance (quadratic drag stabilizes realistic ~350 km/h top speed)
  const drag = (0.0021 * v.speed * Math.abs(v.speed) + 0.24 * v.speed) * surfaceDrag;
  const driftDrag = input.handbrake ? 4.2 * Math.sign(v.speed) : 0;

  const topSpeedCap = v.boosting ? 105 : 97.5;
  const fwdX = Math.sin(v.heading);
  const fwdZ = Math.cos(v.heading);
  const rightX = -Math.cos(v.heading);
  const rightZ = Math.sin(v.heading);

  // Decompose current world velocity into forward & lateral components
  let fwdVel = v.vx * fwdX + v.vz * fwdZ;
  let latVel = v.vx * rightX + v.vz * rightZ;

  fwdVel = clamp(fwdVel + (forwardAccel - drag - driftDrag) * dt, -18, topSpeedCap);
  if (Math.abs(fwdVel) < 0.18 && throttle < 0.02 && brake < 0.02) {
    fwdVel = 0;
  }

  // Yaw & lateral grip: turning right (+steerInput) turns clockwise (-heading around +Y)
  const gripFactor = input.handbrake ? 1.45 : v.offTrack ? 4.2 : 6.8;
  const steerDir = fwdVel >= -0.2 ? 1 : -1;
  const turnAuthority = clamp(Math.abs(fwdVel) / 6.0, 0, 1) * (1.0 / (1 + Math.abs(fwdVel) * 0.01));
  const targetYawRate = -steerInput * steerDir * (input.handbrake ? 2.55 : 1.78) * turnAuthority;
  v.yawRate = damp(v.yawRate, targetYawRate, input.handbrake ? 8.0 : 11.0, dt);
  v.heading = wrapAngle(v.heading + v.yawRate * dt);

  // Transform world momentum into the rotated car frame so yaw induces authentic slip angle
  const oldVx = v.vx;
  const oldVz = v.vz;
  const newFwdX = Math.sin(v.heading);
  const newFwdZ = Math.cos(v.heading);
  const newRightX = -Math.cos(v.heading);
  const newRightZ = Math.sin(v.heading);

  const projLat = oldVx * newRightX + oldVz * newRightZ;
  latVel = damp(projLat, latVel, input.handbrake ? 0.4 : 0.8, dt);
  latVel = damp(latVel, 0, gripFactor, dt);
  if (input.handbrake && Math.abs(fwdVel) > 10) {
    latVel -= steerInput * Math.abs(fwdVel) * 0.48 * dt;
  }

  v.vx = newFwdX * fwdVel + newRightX * latVel;
  v.vz = newFwdZ * fwdVel + newRightZ * latVel;
  v.speed = fwdVel;
  v.lateralSpeed = latVel;
  v.slipAngle = Math.abs(fwdVel) > 3 ? Math.atan2(latVel, Math.abs(fwdVel)) : 0;

  // Move position
  v.x += v.vx * dt;
  v.z += v.vz * dt;

  // Project onto track spline & handle soft curbing + guardrail containment
  const prevS = v.trackS;
  const proj = projectOntoTrack(v.x, v.z, v.trackS);
  const maxWallDist = proj.sample.halfWidth + 0.55;
  const curbEdge = proj.sample.halfWidth - 1.35;

  v.offTrack = Math.abs(proj.lateralOffset) > curbEdge;

  if (Math.abs(proj.lateralOffset) > maxWallDist) {
    const sign = Math.sign(proj.lateralOffset);
    v.x = proj.sample.x + proj.sample.rx * sign * maxWallDist;
    v.z = proj.sample.z + proj.sample.rz * sign * maxWallDist;

    // Reflect/damp velocity along normal into guardrail
    const vNorm = v.vx * proj.sample.rx * sign + v.vz * proj.sample.rz * sign;
    if (vNorm > 0) {
      v.vx -= proj.sample.rx * sign * vNorm * 1.18;
      v.vz -= proj.sample.rz * sign * vNorm * 1.18;
      v.vx *= 0.88;
      v.vz *= 0.88;
      v.speed = v.vx * newFwdX + v.vz * newFwdZ;
      v.wallHitImpulse = clamp(vNorm / 14, 0.15, 1.0);
    }
    // Gently align nose along track wall tangent on hard scrape
    const tangentHeading = Math.atan2(proj.sample.tx, proj.sample.tz);
    const diff = wrapAngle(tangentHeading - v.heading);
    if (Math.abs(diff) < 1.2) {
      v.heading = wrapAngle(v.heading + diff * 0.22);
    }
    v.lateralOffset = sign * maxWallDist;
  } else {
    v.lateralOffset = proj.lateralOffset;
  }

  v.trackS = proj.s;
  v.y = proj.sample.y;

  // RPM, turbo spool, blow-off valve & lift-off crackle
  const targetRpm = computeRpmForSpeed(Math.abs(v.speed), v.gear);
  v.rpm = damp(v.rpm, v.shiftTimer > 0 && v.lastShiftDir === 1 ? targetRpm * 0.84 : targetRpm, 14, dt);

  const targetTurbo = throttle * clamp((v.rpm - 2600) / 5600, 0, 1) * (v.boosting ? 1.25 : 1.0);
  v.turboBoost = damp(v.turboBoost, targetTurbo, 5.5, dt);

  if (prevTurbo > 0.45 && throttle < 0.12 && v.blowOffPulse <= 0.05) {
    v.blowOffPulse = Math.min(1, prevTurbo);
    v.backfirePulse = Math.max(v.backfirePulse, 0.65);
  }

  // Carbon-ceramic brake rotor glow
  const brakingHard = brake > 0.25 && Math.abs(v.speed) > 10;
  v.brakeGlow = damp(v.brakeGlow, brakingHard ? clamp(Math.abs(v.speed) / 55, 0.35, 1.0) : 0, brakingHard ? 3.8 : 0.65, dt);

  // Suspension pitch (squat under accel, dive under brake) & body roll
  const longAccel = (v.speed - prevSpeed) / Math.max(dt, 0.001);
  const targetPitch = clamp(-longAccel * 0.0022, -0.045, 0.045);
  const targetRoll = clamp(v.yawRate * clamp(v.speed / 35, 0, 1) * 0.032, -0.06, 0.06);
  v.pitch = damp(v.pitch, targetPitch, 9, dt);
  v.roll = damp(v.roll, targetRoll, 9, dt);
  v.suspensionBump = v.offTrack ? Math.sin(v.trackS * 1200) * 0.025 : 0;

  // Drift scoring
  const absSlip = Math.abs(v.slipAngle);
  if (absSlip > 0.19 && Math.abs(v.speed) > 13 && !v.offTrack) {
    v.drifting = true;
    const pts = (absSlip * 110 + Math.abs(v.speed) * 2.1) * dt;
    v.driftScoreCurrent += pts;
    v.bestDrift = Math.max(v.bestDrift, Math.round(v.driftScoreCurrent));
  } else {
    if (v.drifting && v.driftScoreCurrent > 10) {
      v.driftScoreTotal += Math.round(v.driftScoreCurrent);
    }
    v.drifting = false;
    v.driftScoreCurrent = 0;
  }

  // Wheel rotation & top speed
  v.wheelSpin += (v.speed / 0.34) * dt;
  v.topSpeedKmh = Math.max(v.topSpeedKmh, Math.abs(v.speed) * 3.6);

  // Checkpoint tracking (prevents lap skipping by reversing across start/finish)
  TRACK_CHECKPOINTS_S.forEach((cpS, idx) => {
    if (Math.abs(deltaS(v.trackS, cpS)) < 0.05) {
      v.checkpointMask |= 1 << idx;
    }
  });

  // Start/finish line crossing detection (forward crossing)
  const prevFromStart = deltaS(START_LINE_S, prevS);
  const currFromStart = deltaS(START_LINE_S, v.trackS);
  const allCheckpointsHit = v.checkpointMask === (1 << TRACK_CHECKPOINTS_S.length) - 1;
  if (prevFromStart < 0 && currFromStart >= 0 && allCheckpointsHit) {
    if (v.bestLapMs === null || v.lapTimeMs < v.bestLapMs) {
      v.bestLapMs = v.lapTimeMs;
    }
    v.checkpointMask = 0;
    v.lapTimeMs = 0;
    if (v.lap >= v.totalLaps) {
      v.finished = true;
      if (v.driftScoreCurrent > 10) {
        v.driftScoreTotal += Math.round(v.driftScoreCurrent);
        v.driftScoreCurrent = 0;
      }
    } else {
      v.lap += 1;
    }
  }

  return v;
}

export function stepRival(r: RivalState, rawDt: number, raceActive: boolean, timeSec: number): void {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (!raceActive) {
    r.speed = 0;
    return;
  }

  const sp = sampleTrack(r.trackS);
  const lookAhead = sampleTrack(r.trackS + 0.02);
  const cornerSeverity = clamp(Math.abs(lookAhead.curvature) * 14, 0, 1);
  const targetSpeed = r.baseSpeed * (1 - cornerSeverity * 0.42);

  r.brakeGlow = damp(r.brakeGlow, targetSpeed < r.speed - 3 ? 0.8 : 0, 3.0, dt);
  r.speed = damp(r.speed, targetSpeed, targetSpeed > r.speed ? 1.4 : 2.8, dt);

  // Subtle weaving along racing line
  r.targetOffset = Math.sin(timeSec * 0.35 + r.baseSpeed) * (sp.halfWidth * 0.42);
  r.lateralOffset = damp(r.lateralOffset, r.targetOffset, 1.5, dt);

  const prevFromStart = deltaS(START_LINE_S, r.trackS);
  const distM = r.speed * dt;
  const ds = distM / TRACK_TOTAL_LENGTH;
  r.trackS = wrapS(r.trackS + ds);
  const currFromStart = deltaS(START_LINE_S, r.trackS);
  if (prevFromStart < 0 && currFromStart >= 0 && r.speed > 5 && r.progress > r.lap + 0.5) {
    r.lap += 1;
  }

  const p = trackPointToWorld(r.trackS, r.lateralOffset);
  r.x = p.x;
  r.y = p.y;
  r.z = p.z;
  r.heading = trackHeadingAt(r.trackS);
  r.steerAngle = clamp(-lookAhead.curvature * 3.8, -0.35, 0.35);
  r.wheelSpin += (r.speed / 0.34) * dt;
  const rel = deltaS(START_LINE_S, r.trackS);
  const preStart = r.lap === 1 && r.progress <= 1.15 && rel < 0;
  r.progress = preStart ? r.lap + rel : r.lap + wrapS(r.trackS - START_LINE_S);
}

export function computePlayerPosition(v: VehicleState, rivals: RivalState[]): number {
  const rel = deltaS(START_LINE_S, v.trackS);
  const preStart = v.lap === 1 && v.checkpointMask === 0 && rel < 0 && rel > -0.15;
  const playerProgress = preStart ? v.lap + rel : v.lap + wrapS(v.trackS - START_LINE_S);
  let pos = 1;
  for (const r of rivals) {
    if (r.progress > playerProgress) pos += 1;
  }
  return pos;
}

export function isWrongWay(v: VehicleState): boolean {
  if (v.speed < 4) return false;
  const sp = sampleTrack(v.trackS);
  const dot = Math.sin(v.heading) * sp.tx + Math.cos(v.heading) * sp.tz;
  return dot < -0.35;
}

export function loadSavedRecords(): SavedRecords {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { bestTotalTimeMs: null, bestLapMs: null, topSpeedKmh: 0, bestDrift: 0 };
    const parsed = JSON.parse(raw) as Partial<SavedRecords>;
    return {
      bestTotalTimeMs: typeof parsed.bestTotalTimeMs === 'number' ? parsed.bestTotalTimeMs : null,
      bestLapMs: typeof parsed.bestLapMs === 'number' ? parsed.bestLapMs : null,
      topSpeedKmh: typeof parsed.topSpeedKmh === 'number' ? parsed.topSpeedKmh : 0,
      bestDrift: typeof parsed.bestDrift === 'number' ? parsed.bestDrift : 0,
    };
  } catch {
    return { bestTotalTimeMs: null, bestLapMs: null, topSpeedKmh: 0, bestDrift: 0 };
  }
}

export function saveRaceResult(v: VehicleState, position: number, totalCars: number): RaceResult {
  const prev = loadSavedRecords();
  const isNewBest = prev.bestTotalTimeMs === null || v.totalTimeMs < prev.bestTotalTimeMs;
  const bestLapMs = v.bestLapMs ?? v.totalTimeMs;

  const updated: SavedRecords = {
    bestTotalTimeMs: isNewBest ? v.totalTimeMs : prev.bestTotalTimeMs,
    bestLapMs: prev.bestLapMs === null ? bestLapMs : Math.min(prev.bestLapMs, bestLapMs),
    topSpeedKmh: Math.max(prev.topSpeedKmh, Math.round(v.topSpeedKmh)),
    bestDrift: Math.max(prev.bestDrift, Math.round(v.bestDrift)),
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // ignore quota errors
  }

  return {
    position,
    totalCars,
    totalTimeMs: Math.round(v.totalTimeMs),
    bestLapMs: Math.round(bestLapMs),
    topSpeedKmh: Math.round(v.topSpeedKmh),
    bestDrift: Math.round(v.bestDrift),
    driftTotal: Math.round(v.driftScoreTotal),
    isNewBest,
  };
}
