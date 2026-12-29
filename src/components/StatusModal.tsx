import { Play, RotateCcw, SlidersHorizontal, Trophy } from 'lucide-react';
import { RaceResult } from '../game/types';
import { formatRaceTime } from './HudOverlay';

interface PauseModalProps {
  onResume: () => void;
  onRestart: () => void;
  onShowroom: () => void;
  onTitle: () => void;
}

export function PauseModal({ onResume, onRestart, onShowroom, onTitle }: PauseModalProps) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-black/55">
      <div className="w-full max-w-xs bg-[rgba(11,13,18,0.96)] border border-white/18 rounded-sm p-6 shadow-2xl">
        <h2 className="font-display text-2xl font-bold tracking-[0.14em] uppercase text-white mb-5">
          Paused
        </h2>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="min-h-[46px] w-full bg-[#d92b2b] hover:bg-[#eb3535] text-white font-display font-bold text-xs tracking-[0.14em] uppercase flex items-center justify-center gap-2 rounded-sm cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            Resume
          </button>

          <button
            type="button"
            onClick={onRestart}
            className="min-h-[44px] w-full bg-white/8 hover:bg-white/14 border border-white/14 text-white font-display font-semibold text-xs tracking-[0.12em] uppercase flex items-center justify-center gap-2 rounded-sm cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restart Race
          </button>

          <button
            type="button"
            onClick={onShowroom}
            className="min-h-[44px] w-full bg-white/5 hover:bg-white/12 border border-white/12 text-white/85 font-display font-semibold text-xs tracking-[0.12em] uppercase flex items-center justify-center gap-2 rounded-sm cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Showroom
          </button>

          <button
            type="button"
            onClick={onTitle}
            className="min-h-[40px] w-full text-white/55 hover:text-white text-xs tracking-wider uppercase cursor-pointer"
          >
            Main Menu
          </button>
        </div>
      </div>
    </div>
  );
}

interface FinishModalProps {
  result: RaceResult;
  onRaceAgain: () => void;
  onShowroom: () => void;
}

export function FinishModal({ result, onRaceAgain, onShowroom }: FinishModalProps) {
  const podiumLabel =
    result.position === 1
      ? '1st Place'
      : result.position === 2
      ? '2nd Place'
      : result.position === 3
      ? '3rd Place'
      : `${result.position}th Place`;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-black/60">
      <div className="w-full max-w-sm bg-[rgba(11,13,18,0.96)] border border-white/18 rounded-sm p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[11px] font-medium tracking-[0.2em] uppercase text-amber-400">
            Checkered Flag
          </span>
          {result.isNewBest && (
            <span className="text-[11px] font-mono-tech text-emerald-400">NEW BEST</span>
          )}
        </div>
        <h2 className="font-display text-3xl font-extrabold tracking-wide text-white flex items-center gap-2.5 mb-5">
          <Trophy className="w-6 h-6 text-amber-400" />
          {podiumLabel}
        </h2>

        <div className="grid grid-cols-2 gap-3 mb-6 border-y border-white/10 py-4">
          <div>
            <div className="text-[10px] tracking-[0.18em] uppercase text-white/45">Total Time</div>
            <div className="font-mono-tech text-lg font-bold text-white mt-0.5">
              {formatRaceTime(result.totalTimeMs)}
            </div>
          </div>
          <div>
            <div className="text-[10px] tracking-[0.18em] uppercase text-white/45">Best Lap</div>
            <div className="font-mono-tech text-lg font-bold text-white mt-0.5">
              {formatRaceTime(result.bestLapMs)}
            </div>
          </div>
          <div>
            <div className="text-[10px] tracking-[0.18em] uppercase text-white/45">Top Speed</div>
            <div className="font-mono-tech text-lg font-bold text-white mt-0.5">
              {result.topSpeedKmh} <span className="text-xs text-white/50 font-normal">km/h</span>
            </div>
          </div>
          <div>
            <div className="text-[10px] tracking-[0.18em] uppercase text-white/45">Best Drift</div>
            <div className="font-mono-tech text-lg font-bold text-amber-300 mt-0.5">
              {result.bestDrift}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onRaceAgain}
            className="min-h-[46px] w-full bg-[#d92b2b] hover:bg-[#eb3535] text-white font-display font-bold text-xs tracking-[0.14em] uppercase flex items-center justify-center gap-2 rounded-sm cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Race Again
          </button>

          <button
            type="button"
            onClick={onShowroom}
            className="min-h-[44px] w-full bg-white/8 hover:bg-white/14 border border-white/14 text-white font-display font-semibold text-xs tracking-[0.12em] uppercase flex items-center justify-center gap-2 rounded-sm cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Showroom
          </button>
        </div>
      </div>
    </div>
  );
}
