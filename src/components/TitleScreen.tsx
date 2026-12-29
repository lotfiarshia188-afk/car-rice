import { Play, SlidersHorizontal } from 'lucide-react';

interface TitleScreenProps {
  bestLapFormatted: string | null;
  onStartRace: () => void;
  onOpenShowroom: () => void;
}

export function TitleScreen({ bestLapFormatted, onStartRace, onOpenShowroom }: TitleScreenProps) {
  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6 sm:p-10 md:p-14">
      {/* Subtle left-side contrast scrim so typography reads crisply over rain & horizon */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'linear-gradient(100deg, rgba(7,9,14,0.82) 0%, rgba(7,9,14,0.48) 38%, rgba(7,9,14,0.08) 72%, rgba(7,9,14,0.22) 100%)',
        }}
      />

      {/* Top empty breather + quiet best-lap record */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3 text-xs font-medium tracking-[0.22em] text-white/65">
          <span>COASTAL VIADUCT</span>
          {bestLapFormatted && (
            <>
              <span aria-hidden="true" className="text-white/30">·</span>
              <span className="font-mono-tech text-amber-400">BEST {bestLapFormatted}</span>
            </>
          )}
        </div>
      </div>

      {/* Asymmetric negative-space Title Lockup & Actions */}
      <div className="max-w-md my-auto sm:my-0 sm:mb-8">
        {/* Bespoke inline SVG Motorsport Crest Emblem */}
        <svg
          viewBox="0 0 280 86"
          className="w-64 sm:w-80 h-auto mb-5 drop-shadow-[0_4px_20px_rgba(0,0,0,0.65)]"
          role="img"
          aria-label="Riva Corsa emblem"
        >
          <defs>
            <linearGradient id="crestRed" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#e53935" />
              <stop offset="100%" stopColor="#8c1118" />
            </linearGradient>
          </defs>
          {/* Shield emblem */}
          <path
            d="M28 8 L54 14 L50 50 C48 64 38 74 28 79 C18 74 8 64 6 50 L2 14 Z"
            fill="url(#crestRed)"
            stroke="rgba(255,255,255,0.85)"
            strokeWidth="2"
          />
          <path d="M28 15 L45 19 L42 48 C40 58 34 65 28 69" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
          {/* Stylized geometric winged apex mark */}
          <path d="M16 49 L28 24 L40 49 L33 49 L28 38 L23 49 Z" fill="#f7f8fa" />
          <path d="M21 54 L35 54 L33 58 L23 58 Z" fill="#f59e0b" />
          {/* Wordmark */}
          <text
            x="70"
            y="46"
            fill="#f7f8fa"
            fontFamily="Oxanium, sans-serif"
            fontWeight="800"
            fontSize="40"
            letterSpacing="3"
          >
            RIVA
          </text>
          <text
            x="72"
            y="72"
            fill="#d92b2b"
            fontFamily="Oxanium, sans-serif"
            fontWeight="700"
            fontSize="24"
            letterSpacing="9"
          >
            CORSA
          </text>
          <line x1="72" y1="52" x2="262" y2="52" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
        </svg>

        <h1 className="sr-only">Riva Corsa</h1>

        <div className="pointer-events-auto flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onStartRace}
            className="min-h-[48px] px-7 py-3 bg-[#d92b2b] hover:bg-[#eb3535] active:scale-[0.98] text-white font-display font-bold tracking-[0.12em] text-sm uppercase flex items-center gap-2.5 rounded-sm shadow-[0_10px_30px_rgba(217,43,43,0.38)] transition-all cursor-pointer whitespace-nowrap"
          >
            <Play className="w-4 h-4 fill-current" />
            Drive
          </button>

          <button
            type="button"
            onClick={onOpenShowroom}
            className="min-h-[48px] px-6 py-3 bg-[rgba(12,15,22,0.88)] hover:bg-[rgba(24,29,40,0.95)] active:scale-[0.98] text-white/90 font-display font-semibold tracking-[0.12em] text-sm uppercase flex items-center gap-2 rounded-sm border border-white/20 transition-all cursor-pointer whitespace-nowrap"
          >
            <SlidersHorizontal className="w-4 h-4" />
            Showroom
          </button>
        </div>
      </div>

      {/* Single flat borderless control hint line */}
      <div className="flex items-center justify-between text-[11px] sm:text-xs text-white/55 tracking-wide">
        <span className="truncate">
          WASD / Touch Drive · Space Drift · Shift Boost · Q/E Shift · C Camera · P Pause
        </span>
      </div>
    </div>
  );
}
