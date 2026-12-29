import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Flame,
  Pause,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { HudSnapshot } from '../game/types';

interface HudOverlayProps {
  hud: HudSnapshot;
  muted: boolean;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onOpenShowroom: () => void;
  onPause: () => void;
  onTouchSteer: (dir: -1 | 0 | 1) => void;
  onTouchThrottle: (down: boolean) => void;
  onTouchBrake: (down: boolean) => void;
  onTouchDrift: (down: boolean) => void;
  onTouchBoost: (down: boolean) => void;
  onShift: (dir: -1 | 1) => void;
}

export function formatRaceTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const hundredths = Math.floor((safe % 1000) / 10);
  return `${mins}:${secs.toString().padStart(2, '0')}.${hundredths.toString().padStart(2, '0')}`;
}

export function HudOverlay({
  hud,
  muted,
  onToggleMute,
  onCycleCamera,
  onOpenShowroom,
  onPause,
  onTouchSteer,
  onTouchThrottle,
  onTouchBrake,
  onTouchDrift,
  onTouchBoost,
  onShift,
}: HudOverlayProps) {
  const rpmRatio = Math.max(0, Math.min(1, hud.rpm / hud.redlineRpm));
  const arcLen = 204; // SVG stroke dasharray for 230deg sweep
  const dashOffset = arcLen * (1 - rpmRatio);
  const gearLabel = hud.gear === -1 ? 'R' : hud.gear === 0 ? 'N' : String(hud.gear);
  const isRedline = rpmRatio > 0.89;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3 sm:p-5">
      {/* Top Perimeter Stack */}
      <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        {/* Corner Cluster 1: Position, Lap & Time */}
        <div className="bg-[rgba(11,13,18,0.82)] border border-white/12 rounded-sm px-3.5 py-2 flex items-baseline gap-4">
          <div className="flex items-baseline gap-1">
            <span className="text-[10px] tracking-[0.18em] uppercase text-white/55 mr-1">POS</span>
            <span className="hud-numeral text-2xl sm:text-3xl font-bold text-white leading-none">
              {hud.position}
            </span>
            <span className="text-xs font-mono-tech text-white/45">/{hud.totalCars}</span>
          </div>

          <div className="h-6 w-px bg-white/12 self-center" />

          <div className="flex items-baseline gap-1">
            <span className="text-[10px] tracking-[0.18em] uppercase text-white/55 mr-1">LAP</span>
            <span className="hud-numeral text-2xl sm:text-3xl font-bold text-white leading-none">
              {hud.lap}
            </span>
            <span className="text-xs font-mono-tech text-white/45">/{hud.totalLaps}</span>
          </div>

          <div className="hidden sm:block h-6 w-px bg-white/12 self-center" />

          <div className="hidden sm:flex flex-col leading-tight">
            <span className="text-[9px] tracking-[0.18em] uppercase text-white/50">LAP TIME</span>
            <span className="font-mono-tech text-sm font-semibold text-white">
              {formatRaceTime(hud.lapTimeMs)}
            </span>
          </div>
        </div>

        {/* Corner Cluster 2: Compact Square Utility Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-11 h-11 flex items-center justify-center bg-[rgba(11,13,18,0.84)] hover:bg-[rgba(24,29,39,0.94)] border border-white/15 rounded-sm text-white/85 cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Switch camera view"
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            className="w-11 h-11 flex items-center justify-center bg-[rgba(11,13,18,0.84)] hover:bg-[rgba(24,29,39,0.94)] border border-white/15 rounded-sm text-white/85 cursor-pointer"
          >
            <Camera className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Open showroom"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenShowroom();
            }}
            className="w-11 h-11 hidden sm:flex items-center justify-center bg-[rgba(11,13,18,0.84)] hover:bg-[rgba(24,29,39,0.94)] border border-white/15 rounded-sm text-white/85 cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Pause race"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="w-11 h-11 flex items-center justify-center bg-[rgba(11,13,18,0.84)] hover:bg-[rgba(24,29,39,0.94)] border border-white/15 rounded-sm text-white/85 cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mobile Compact Telemetry Bar (keeps bottom edge clear for thumb pads with zero clipping at 390px) */}
      <div className="sm:hidden flex items-center justify-between gap-2 bg-[rgba(11,13,18,0.84)] border border-white/12 rounded-sm px-3 py-1.5 w-full max-w-[240px]">
        <div className="flex items-baseline gap-1.5">
          <span className="hud-numeral text-2xl font-extrabold text-white leading-none">
            {hud.speedKmh}
          </span>
          <span className="text-[9px] tracking-[0.18em] uppercase text-white/50">KM/H</span>
        </div>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onShift(1);
          }}
          aria-label={`Gear ${gearLabel}, tap to shift up`}
          className={`pointer-events-auto font-display text-lg font-extrabold px-2 py-0.5 rounded-[2px] border border-white/15 leading-none cursor-pointer ${
            isRedline ? 'text-red-400 bg-red-950/50' : 'text-white bg-white/5'
          }`}
        >
          {gearLabel}
        </button>

        <div className="flex-1 min-w-[44px] h-1.5 bg-white/12 overflow-hidden rounded-[1px]">
          <div
            className="h-full transition-transform duration-75 origin-left"
            style={{
              transform: `scaleX(${Math.max(0, Math.min(1, hud.nitro / 100))})`,
              backgroundColor: hud.boosting ? '#5bb6ff' : '#f59e0b',
            }}
          />
        </div>
      </div>
      </div>

      {/* Transient Center Status Alerts (never blocks normal driving!) */}
      <div className="flex flex-col items-center justify-center pointer-events-none gap-2">
        {hud.countdownSec > 0 && hud.countdownSec <= 3 && (
          <div className="hud-numeral text-7xl sm:text-8xl font-extrabold text-white tracking-wider">
            {hud.countdownSec}
          </div>
        )}
        {hud.wrongWay && (
          <div className="px-4 py-1.5 bg-[#d92b2b] text-white font-display font-bold tracking-[0.2em] text-sm uppercase rounded-sm">
            Wrong Way
          </div>
        )}
        {hud.drifting && hud.driftCurrent > 15 && (
          <div className="text-center">
            <div className="text-[10px] tracking-[0.24em] uppercase text-amber-400 font-semibold">
              Drift
            </div>
            <div className="hud-numeral text-3xl font-bold text-amber-300">
              +{hud.driftCurrent}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Perimeter Row: Mobile Thumb Controls + Precision Tachometer Cluster */}
      <div className="flex items-end justify-between gap-2">
        {/* Left Thumb Zone (Mobile / Touch Steering) */}
        <div className="pointer-events-auto flex items-end gap-1.5 sm:gap-2 touch-pad">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Steer left"
            onPointerDown={() => onTouchSteer(-1)}
            onPointerUp={() => onTouchSteer(0)}
            onPointerLeave={() => onTouchSteer(0)}
            onPointerCancel={() => onTouchSteer(0)}
            className="w-14 h-14 md:opacity-60 hover:opacity-100 active:bg-white/20 bg-[rgba(11,13,18,0.8)] border border-white/18 rounded-sm flex items-center justify-center text-white touch-pad cursor-pointer"
          >
            <ChevronLeft className="w-7 h-7" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Steer right"
            onPointerDown={() => onTouchSteer(1)}
            onPointerUp={() => onTouchSteer(0)}
            onPointerLeave={() => onTouchSteer(0)}
            onPointerCancel={() => onTouchSteer(0)}
            className="w-14 h-14 md:opacity-60 hover:opacity-100 active:bg-white/20 bg-[rgba(11,13,18,0.8)] border border-white/18 rounded-sm flex items-center justify-center text-white touch-pad cursor-pointer"
          >
            <ChevronRight className="w-7 h-7" />
          </button>
        </div>

        {/* Center-Right: Mobile Pedals + Radial Tachometer & Speed Cluster */}
        <div className="flex items-end gap-2.5 sm:gap-4">
          {/* Compact Manual Shift Paddles & Nitro/Drift Touch Pads */}
          <div className="pointer-events-auto flex items-end gap-1.5 touch-pad">
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                tabIndex={-1}
                aria-label="Boost"
                onPointerDown={() => onTouchBoost(true)}
                onPointerUp={() => onTouchBoost(false)}
                onPointerLeave={() => onTouchBoost(false)}
                onPointerCancel={() => onTouchBoost(false)}
                className={`min-w-[48px] h-11 px-2 border rounded-sm flex items-center justify-center touch-pad cursor-pointer ${
                  hud.boosting
                    ? 'bg-sky-500/80 border-sky-300 text-white'
                    : 'bg-[rgba(11,13,18,0.82)] border-white/18 text-amber-300'
                }`}
              >
                <Flame className="w-4 h-4" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label="Brake"
                onPointerDown={() => onTouchBrake(true)}
                onPointerUp={() => onTouchBrake(false)}
                onPointerLeave={() => onTouchBrake(false)}
                onPointerCancel={() => onTouchBrake(false)}
                className="min-w-[48px] h-14 px-2.5 bg-[rgba(11,13,18,0.82)] active:bg-[#d92b2b]/80 border border-white/18 rounded-sm text-[10px] font-display font-bold tracking-wider uppercase text-white/85 touch-pad cursor-pointer"
              >
                BRK
              </button>
            </div>

            <div className="flex flex-col gap-1.5 sm:hidden">
              <button
                type="button"
                tabIndex={-1}
                aria-label="Drift handbrake"
                onPointerDown={() => onTouchDrift(true)}
                onPointerUp={() => onTouchDrift(false)}
                onPointerLeave={() => onTouchDrift(false)}
                onPointerCancel={() => onTouchDrift(false)}
                className="min-w-[52px] h-11 px-2 bg-[rgba(11,13,18,0.82)] active:bg-amber-500/70 border border-white/18 rounded-sm text-[10px] font-display font-bold tracking-wider uppercase text-amber-300 touch-pad cursor-pointer"
              >
                DRF
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label="Accelerate"
                onPointerDown={() => onTouchThrottle(true)}
                onPointerUp={() => onTouchThrottle(false)}
                onPointerLeave={() => onTouchThrottle(false)}
                onPointerCancel={() => onTouchThrottle(false)}
                className="min-w-[56px] h-14 px-3 bg-[#d92b2b]/88 active:bg-[#f03e3e] border border-white/25 rounded-sm text-[11px] font-display font-bold tracking-wider uppercase text-white touch-pad cursor-pointer"
              >
                GAS
              </button>
            </div>
          </div>

          {/* World-Matched Motorsport Radial Tachometer Cluster (sm+ desktop/tablet) */}
          <div className="hidden sm:flex relative bg-[rgba(11,13,18,0.86)] border border-white/14 rounded-sm px-3 py-2 items-center gap-3 min-w-[196px]">
            {/* SVG Radial Tach Arc */}
            <div className="relative w-14 h-14 sm:w-20 sm:h-20 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 100 100" className="w-full h-full -rotate-[205deg]">
                <circle
                  cx="50"
                  cy="50"
                  r="42"
                  fill="none"
                  stroke="rgba(255,255,255,0.12)"
                  strokeWidth="7"
                  strokeDasharray={`${arcLen} 300`}
                  strokeLinecap="butt"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="42"
                  fill="none"
                  stroke={isRedline ? '#ff2c2c' : rpmRatio > 0.7 ? '#f59e0b' : '#f4f5f7'}
                  strokeWidth="7"
                  strokeDasharray={`${arcLen} 300`}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="butt"
                />
              </svg>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onShift(1);
                }}
                aria-label={`Gear ${gearLabel}, click to shift up`}
                className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center cursor-pointer"
              >
                <span
                  className={`font-display text-xl sm:text-3xl font-extrabold leading-none ${
                    isRedline ? 'text-red-400' : 'text-white'
                  }`}
                >
                  {gearLabel}
                </span>
                <span className="text-[8px] sm:text-[9px] tracking-[0.16em] text-white/45 uppercase mt-0.5">
                  {hud.autoGearbox ? 'AUTO' : 'MAN'}
                </span>
              </button>
            </div>

            {/* Digital Speed & Nitro Bar */}
            <div className="flex flex-col items-end flex-1 min-w-0">
              <div className="hud-numeral text-3xl sm:text-4xl font-extrabold text-white leading-none">
                {hud.speedKmh}
              </div>
              <div className="text-[9px] tracking-[0.2em] uppercase text-white/50 mt-0.5">
                KM/H
              </div>

              {/* Nitro Boost Bar */}
              <div className="w-full h-1.5 bg-white/12 mt-2 overflow-hidden rounded-[1px]">
                <div
                  className="h-full transition-transform duration-75 origin-left"
                  style={{
                    transform: `scaleX(${Math.max(0, Math.min(1, hud.nitro / 100))})`,
                    backgroundColor: hud.boosting ? '#5bb6ff' : '#f59e0b',
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
