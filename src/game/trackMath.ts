/**
 * Pure closed-loop coastal viaduct spline math (zero Three.js dependency for unit testing).
 * Forward travel follows increasing s in [0, 1).
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrackSample {
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number; // unit tangent X
  ty: number;
  tz: number; // unit tangent Z
  rx: number; // unit right vector X (tangent x up)
  rz: number; // unit right vector Z
  curvature: number; // signed horizontal curvature
  bankAngle: number; // radians
  halfWidth: number;
}

export interface TrackProjection {
  s: number;
  lateralOffset: number; // signed meters along right vector
  sample: TrackSample;
  distSq: number;
}

export interface TrackControlPoint {
  x: number;
  y: number;
  z: number;
  halfWidth: number;
  bank: number;
}

// A sweeping, grand coastal Riviera circuit (~3.2 km loop) with a cable-stayed harbor bridge straight,
// fast seaside sweepers, climbing cliffside S-curves, vaulted mountain gallery tunnel, high ridge run,
// dramatic downhill hairpin bowl, and panoramic bay return.
const CONTROL_POINTS: TrackControlPoint[] = [
  { x: 0, y: 7.0, z: -260, halfWidth: 10.5, bank: 0.0 },      // 0: Bridge south approach
  { x: 0, y: 7.0, z: 0, halfWidth: 10.5, bank: 0.0 },         // 1: Start / Finish straight on harbor bridge
  { x: 0, y: 7.2, z: 270, halfWidth: 10.5, bank: 0.0 },       // 2: High-speed north bridge straight
  { x: 55, y: 10.5, z: 455, halfWidth: 11.2, bank: 0.08 },    // 3: Fast sweeping Turn 1
  { x: 225, y: 16.5, z: 540, halfWidth: 11.5, bank: 0.1 },    // 4: Cliffside overlook apex
  { x: 430, y: 24.0, z: 470, halfWidth: 10.8, bank: 0.08 },   // 5: Climbing east coastal bend
  { x: 585, y: 31.0, z: 300, halfWidth: 10.4, bank: 0.05 },   // 6: Mountain gallery tunnel entry
  { x: 615, y: 32.5, z: 80, halfWidth: 10.4, bank: 0.02 },    // 7: High ridge tunnel exit & overlook
  { x: 525, y: 26.5, z: -125, halfWidth: 10.8, bank: -0.07 }, // 8: Fast downhill S-curve left
  { x: 390, y: 20.0, z: -205, halfWidth: 10.8, bank: 0.08 },  // 9: Fast downhill S-curve right
  { x: 455, y: 15.5, z: -405, halfWidth: 11.4, bank: 0.11 },  // 10: Wide marina hairpin bowl
  { x: 280, y: 10.5, z: -530, halfWidth: 11.0, bank: 0.09 },  // 11: Harbor promenade sweeper
  { x: 95, y: 7.6, z: -475, halfWidth: 10.6, bank: 0.05 },    // 12: Final chicane return to bridge
];

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function catmullRomRawPoint(tNorm: number): TrackControlPoint {
  const n = CONTROL_POINTS.length;
  const wrapped = ((tNorm % 1) + 1) % 1;
  const scaled = wrapped * n;
  const i1 = Math.floor(scaled) % n;
  const f = scaled - Math.floor(scaled);
  const i0 = (i1 - 1 + n) % n;
  const i2 = (i1 + 1) % n;
  const i3 = (i1 + 2) % n;
  const p0 = CONTROL_POINTS[i0];
  const p1 = CONTROL_POINTS[i1];
  const p2 = CONTROL_POINTS[i2];
  const p3 = CONTROL_POINTS[i3];
  return {
    x: catmullRom(p0.x, p1.x, p2.x, p3.x, f),
    y: catmullRom(p0.y, p1.y, p2.y, p3.y, f),
    z: catmullRom(p0.z, p1.z, p2.z, p3.z, f),
    halfWidth: catmullRom(p0.halfWidth, p1.halfWidth, p2.halfWidth, p3.halfWidth, f),
    bank: catmullRom(p0.bank, p1.bank, p2.bank, p3.bank, f),
  };
}

// Build arc-length parameterized lookup table
const LUT_SIZE = 1080;
const lutRaw: TrackControlPoint[] = [];
const lutArc: number[] = [0];
let totalLength = 0;

for (let i = 0; i < LUT_SIZE; i++) {
  const pt = catmullRomRawPoint(i / LUT_SIZE);
  lutRaw.push(pt);
  if (i > 0) {
    const prev = lutRaw[i - 1];
    const dx = pt.x - prev.x;
    const dy = pt.y - prev.y;
    const dz = pt.z - prev.z;
    totalLength += Math.hypot(dx, dy, dz);
    lutArc.push(totalLength);
  }
}
// Closing segment
{
  const first = lutRaw[0];
  const last = lutRaw[LUT_SIZE - 1];
  totalLength += Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z);
}

export const TRACK_TOTAL_LENGTH = totalLength;
export const TRACK_CHECKPOINTS_S = [0.2, 0.4, 0.6, 0.8];
export const TRACK_BOOST_PADS_S = [0.065, 0.24, 0.41, 0.56, 0.72, 0.89];
// Architectural landmark spans along normalized arc-length
export const BRIDGE_S_RANGE: [number, number] = [0.95, 0.12]; // wraps across Start/Finish straight
export const TUNNEL_S_RANGE: [number, number] = [0.36, 0.46]; // mountain gallery vault

function tForArcFraction(sNorm: number): number {
  const s = ((sNorm % 1) + 1) % 1;
  const target = s * TRACK_TOTAL_LENGTH;
  let lo = 0;
  let hi = LUT_SIZE - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lutArc[mid] <= target) lo = mid;
    else hi = mid - 1;
  }
  const a0 = lutArc[lo];
  const a1 = lo + 1 < LUT_SIZE ? lutArc[lo + 1] : TRACK_TOTAL_LENGTH;
  const seg = Math.max(1e-5, a1 - a0);
  const frac = (target - a0) / seg;
  return (lo + frac) / LUT_SIZE;
}

export function sampleTrack(sNorm: number): TrackSample {
  const s = ((sNorm % 1) + 1) % 1;
  const t = tForArcFraction(s);
  const eps = 1 / 1200;
  const pPrev = catmullRomRawPoint(t - eps);
  const p = catmullRomRawPoint(t);
  const pNext = catmullRomRawPoint(t + eps);

  const dx = pNext.x - pPrev.x;
  const dy = pNext.y - pPrev.y;
  const dz = pNext.z - pPrev.z;
  const len3 = Math.max(1e-6, Math.hypot(dx, dy, dz));
  const tx = dx / len3;
  const ty = dy / len3;
  const tz = dz / len3;

  // Horizontal right vector: cross(up=(0,1,0), forward) -> gives -left; we want
  // cross(forward, up) so steering right (+lateral) goes to the driver's right!
  // Let's check: forward = (0,0,+1), up = (0,1,0).
  // Looking toward +Z from above: driver's RIGHT is -X!
  // cross((0,0,1), (0,1,0)) = (0*0 - 1*1, 1*0 - 0*0, 0*1 - 0*0) = (-1, 0, 0). Exact!
  const hLen = Math.max(1e-6, Math.hypot(tx, tz));
  const rx = -tz / hLen;
  const rz = tx / hLen;

  // Curvature estimate
  const d1x = p.x - pPrev.x;
  const d1z = p.z - pPrev.z;
  const d2x = pNext.x - p.x;
  const d2z = pNext.z - p.z;
  const crossY = d1x * d2z - d1z * d2x;
  const stepLen = Math.max(1e-4, Math.hypot(d1x, d1z) * Math.hypot(d2x, d2z));
  const curvature = crossY / (stepLen * 4.0);

  return {
    s,
    x: p.x,
    y: p.y,
    z: p.z,
    tx,
    ty,
    tz,
    rx,
    rz,
    curvature,
    bankAngle: Math.max(-0.16, Math.min(0.16, p.bank)),
    halfWidth: p.halfWidth,
  };
}

// Coarse cached samples for fast nearest-point projection
const COARSE_COUNT = 360;
const coarseSamples: TrackSample[] = Array.from({ length: COARSE_COUNT }, (_, i) =>
  sampleTrack(i / COARSE_COUNT)
);

export function getStartLineS(): number {
  // Find s closest to (0, 1.5, 0)
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < COARSE_COUNT; i++) {
    const c = coarseSamples[i];
    const d = c.x * c.x + c.z * c.z;
    if (d < bestD) {
      bestD = d;
      best = c.s;
    }
  }
  return best;
}

export const START_LINE_S = getStartLineS();

export function wrapS(s: number): number {
  return ((s % 1) + 1) % 1;
}

export function deltaS(fromS: number, toS: number): number {
  let d = wrapS(toS) - wrapS(fromS);
  if (d > 0.5) d -= 1;
  if (d < -0.5) d += 1;
  return d;
}

export function projectOntoTrack(x: number, z: number, hintS?: number): TrackProjection {
  let bestS = 0;
  let bestDistSq = Infinity;

  if (hintS !== undefined) {
    // Fast local search around hint (±0.08)
    const steps = 32;
    const window = 0.08;
    for (let i = -steps; i <= steps; i++) {
      const candS = wrapS(hintS + (i / steps) * window);
      const sp = sampleTrack(candS);
      const dx = x - sp.x;
      const dz = z - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestS = candS;
      }
    }
  }

  // Fallback global search if hint missing or car jumped far away
  if (bestDistSq > 900) {
    for (let i = 0; i < COARSE_COUNT; i++) {
      const sp = coarseSamples[i];
      const dx = x - sp.x;
      const dz = z - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestS = sp.s;
      }
    }
  }

  // Refine with 2 narrowing passes
  let refineStep = 1 / COARSE_COUNT;
  for (let pass = 0; pass < 3; pass++) {
    for (const dir of [-1, 1]) {
      const candS = wrapS(bestS + dir * refineStep);
      const sp = sampleTrack(candS);
      const dx = x - sp.x;
      const dz = z - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestS = candS;
      }
    }
    refineStep *= 0.45;
  }

  const sample = sampleTrack(bestS);
  const lateralOffset = (x - sample.x) * sample.rx + (z - sample.z) * sample.rz;

  return {
    s: bestS,
    lateralOffset,
    sample,
    distSq: bestDistSq,
  };
}

export function trackPointToWorld(sNorm: number, lateralOffset: number, yOffset = 0): Vec3 {
  const sp = sampleTrack(sNorm);
  return {
    x: sp.x + sp.rx * lateralOffset,
    y: sp.y + yOffset + Math.sin(sp.bankAngle) * lateralOffset * 0.25,
    z: sp.z + sp.rz * lateralOffset,
  };
}

export function trackHeadingAt(sNorm: number): number {
  const sp = sampleTrack(sNorm);
  return Math.atan2(sp.tx, sp.tz);
}
