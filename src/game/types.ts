export type GamePhase = 'title' | 'showroom' | 'playing' | 'paused' | 'gameover';

export type CameraMode = 'chase' | 'low' | 'hood' | 'cockpit';

export type ShowroomCameraPreset = 'hero' | 'rear' | 'wheel' | 'cockpit' | 'engine';

export type MoodPresetId = 'dusk_rain' | 'golden_hour' | 'midnight_wet';

export interface PaintFinish {
  id: string;
  name: string;
  hex: string;
  flakeHex: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  iridescence: number;
  caliperHex: string;
  swatch: string;
}

export interface WheelFinish {
  id: string;
  name: string;
  hex: string;
  metalness: number;
  roughness: number;
}

export interface MoodPreset {
  id: MoodPresetId;
  name: string;
  skyTopHex: string;
  skyHorizonHex: string;
  skyBottomHex: string;
  sunDir: [number, number, number];
  sunColorHex: string;
  sunIntensity: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  hemiIntensity: number;
  rimColorHex: string;
  rimIntensity: number;
  fogHex: string;
  fogDensity: number;
  exposure: number;
  rainDensity: number;
  headlightIntensity: number;
  bloomStrength: number;
  wetness: number;
}

export interface InputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
  boost: boolean;
  shiftUpQueued: boolean;
  shiftDownQueued: boolean;
}

export interface VehicleState {
  // Position on ground in world coordinates
  x: number;
  y: number;
  z: number;
  heading: number; // radians, 0 = +Z
  speed: number; // m/s signed
  vx: number;
  vz: number;
  lateralSpeed: number;
  yawRate: number;
  steerAngle: number; // front wheel angle in radians
  rpm: number; // 900..9200
  gear: number; // 0 = N, 1..7, -1 = R
  autoGearbox: boolean;
  shiftTimer: number; // >0 while clutching/cutting ignition
  lastShiftDir: -1 | 0 | 1;
  turboBoost: number; // 0..1 normalized boost pressure
  blowOffPulse: number; // >0 triggers wastegate flutter audio
  backfirePulse: number; // >0 triggers exhaust pop & flame
  nitro: number; // 0..100
  boosting: boolean;
  brakeGlow: number; // 0..1 carbon-ceramic rotor heat
  slipAngle: number; // radians
  drifting: boolean;
  driftScoreCurrent: number;
  driftScoreTotal: number;
  bestDrift: number;
  wheelSpin: number; // radians accumulated
  pitch: number; // radians squat/dive
  roll: number; // radians body roll
  suspensionBump: number;
  trackS: number; // normalized arc-length 0..1
  lateralOffset: number; // meters from track centerline
  lap: number; // 1..totalLaps
  totalLaps: number;
  checkpointMask: number; // bitmask of checkpoints passed this lap
  lapTimeMs: number;
  bestLapMs: number | null;
  totalTimeMs: number;
  topSpeedKmh: number;
  offTrack: boolean;
  wallHitImpulse: number;
  finished: boolean;
}

export interface RivalState {
  id: string;
  name: string;
  colorHex: string;
  caliperHex: string;
  trackS: number;
  lateralOffset: number;
  targetOffset: number;
  speed: number;
  baseSpeed: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  wheelSpin: number;
  lap: number;
  progress: number; // lap + trackS
  steerAngle: number;
  brakeGlow: number;
}

export interface HudSnapshot {
  speedKmh: number;
  rpm: number;
  redlineRpm: number;
  gear: number;
  turboBoost: number;
  nitro: number;
  boosting: boolean;
  drifting: boolean;
  driftCurrent: number;
  driftTotal: number;
  lap: number;
  totalLaps: number;
  position: number;
  totalCars: number;
  lapTimeMs: number;
  bestLapMs: number | null;
  totalTimeMs: number;
  autoGearbox: boolean;
  wrongWay: boolean;
  countdownSec: number; // 3, 2, 1, 0 (GO)
  offTrack: boolean;
}

export interface RaceResult {
  position: number;
  totalCars: number;
  totalTimeMs: number;
  bestLapMs: number;
  topSpeedKmh: number;
  bestDrift: number;
  driftTotal: number;
  isNewBest: boolean;
}

export interface SavedRecords {
  bestTotalTimeMs: number | null;
  bestLapMs: number | null;
  topSpeedKmh: number;
  bestDrift: number;
}

export const PAINT_FINISHES: PaintFinish[] = [
  {
    id: 'rosso_rubino',
    name: 'Rosso Rubino',
    hex: '#9d141c',
    flakeHex: '#e03e2f',
    metalness: 0.62,
    roughness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    iridescence: 0.14,
    caliperHex: '#f59e0b',
    swatch: '#b81c24',
  },
  {
    id: 'argento_liquido',
    name: 'Argento Liquido',
    hex: '#c4ccd4',
    flakeHex: '#e8eef5',
    metalness: 0.9,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    iridescence: 0.08,
    caliperHex: '#d92b2b',
    swatch: '#cbd2da',
  },
  {
    id: 'blu_notte',
    name: 'Blu Notte',
    hex: '#10284e',
    flakeHex: '#2f65b3',
    metalness: 0.72,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    iridescence: 0.26,
    caliperHex: '#e8eef5',
    swatch: '#1c4480',
  },
  {
    id: 'verde_bosco',
    name: 'Verde Bosco',
    hex: '#113a2c',
    flakeHex: '#2b7a5b',
    metalness: 0.68,
    roughness: 0.23,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    iridescence: 0.2,
    caliperHex: '#d4a33a',
    swatch: '#1d5e47',
  },
  {
    id: 'grigio_titanio',
    name: 'Grigio Titanio',
    hex: '#4f555e',
    flakeHex: '#8d96a3',
    metalness: 0.78,
    roughness: 0.38,
    clearcoat: 0.45,
    clearcoatRoughness: 0.28,
    iridescence: 0.06,
    caliperHex: '#e04f26',
    swatch: '#626974',
  },
  {
    id: 'nero_carbonio',
    name: 'Nero Carbonio',
    hex: '#15181e',
    flakeHex: '#313742',
    metalness: 0.55,
    roughness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    iridescence: 0.12,
    caliperHex: '#d92b2b',
    swatch: '#1d2129',
  },
];

export const WHEEL_FINISHES: WheelFinish[] = [
  { id: 'forged_dark', name: 'Satin Gunmetal', hex: '#2f343d', metalness: 0.88, roughness: 0.26 },
  { id: 'champagne', name: 'Brushed Bronze', hex: '#9a7e55', metalness: 0.92, roughness: 0.22 },
  { id: 'machined', name: 'Diamond Alloy', hex: '#cdd3dc', metalness: 0.96, roughness: 0.16 },
];

export const MOOD_PRESETS: MoodPreset[] = [
  {
    id: 'golden_hour',
    name: 'Riviera Gold',
    skyTopHex: '#184480',
    skyHorizonHex: '#f5b882',
    skyBottomHex: '#2f455c',
    sunDir: [0.64, 0.34, -0.69],
    sunColorHex: '#ffe0b0',
    sunIntensity: 3.1,
    hemiSkyHex: '#92bef0',
    hemiGroundHex: '#4f483e',
    hemiIntensity: 1.45,
    rimColorHex: '#ffdca8',
    rimIntensity: 0.95,
    fogHex: '#b49e96',
    fogDensity: 0.00048,
    exposure: 1.02,
    rainDensity: 0.0,
    headlightIntensity: 0.45,
    bloomStrength: 0.24,
    wetness: 0.38,
  },
  {
    id: 'dusk_rain',
    name: 'Azure Dusk',
    skyTopHex: '#0f2752',
    skyHorizonHex: '#e88e72',
    skyBottomHex: '#162438',
    sunDir: [-0.66, 0.22, -0.72],
    sunColorHex: '#ffb88c',
    sunIntensity: 2.65,
    hemiSkyHex: '#6c98d4',
    hemiGroundHex: '#252936',
    hemiIntensity: 1.25,
    rimColorHex: '#84b4f0',
    rimIntensity: 1.25,
    fogHex: '#35435e',
    fogDensity: 0.00062,
    exposure: 1.08,
    rainDensity: 0.85,
    headlightIntensity: 1.25,
    bloomStrength: 0.36,
    wetness: 0.88,
  },
  {
    id: 'midnight_wet',
    name: 'Midnight Bay',
    skyTopHex: '#071228',
    skyHorizonHex: '#23426b',
    skyBottomHex: '#090e1c',
    sunDir: [-0.42, 0.44, -0.79],
    sunColorHex: '#a6c8f5',
    sunIntensity: 1.85,
    hemiSkyHex: '#3c6296',
    hemiGroundHex: '#161b26',
    hemiIntensity: 0.95,
    rimColorHex: '#9ac4ff',
    rimIntensity: 1.45,
    fogHex: '#16243b',
    fogDensity: 0.00072,
    exposure: 1.16,
    rainDensity: 0.75,
    headlightIntensity: 1.5,
    bloomStrength: 0.46,
    wetness: 0.95,
  },
];
