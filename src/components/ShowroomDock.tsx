import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  DoorOpen,
  Play,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  MOOD_PRESETS,
  MoodPreset,
  PAINT_FINISHES,
  PaintFinish,
  ShowroomCameraPreset,
  WHEEL_FINISHES,
  WheelFinish,
} from '../game/types';

interface ShowroomDockProps {
  paint: PaintFinish;
  wheelFinish: WheelFinish;
  mood: MoodPreset;
  inspectOpen: boolean;
  muted: boolean;
  exporting: boolean;
  onSelectPaint: (p: PaintFinish) => void;
  onSelectWheel: (w: WheelFinish) => void;
  onSelectMood: (m: MoodPreset) => void;
  onSelectCamera: (c: ShowroomCameraPreset) => void;
  onToggleInspect: () => void;
  onRevTest: () => void;
  onExportGLB: () => void;
  onToggleMute: () => void;
  onStartRace: () => void;
  onBackTitle: () => void;
}

const CAM_PRESETS: Array<{ id: ShowroomCameraPreset; label: string }> = [
  { id: 'hero', label: 'Hero' },
  { id: 'rear', label: 'Rear' },
  { id: 'wheel', label: 'Brake' },
  { id: 'cockpit', label: 'Cabin' },
  { id: 'engine', label: 'V10 Bay' },
];

type DockTab = 'paint' | 'camera' | 'env';

export function ShowroomDock({
  paint,
  wheelFinish,
  mood,
  inspectOpen,
  muted,
  exporting,
  onSelectPaint,
  onSelectWheel,
  onSelectMood,
  onSelectCamera,
  onToggleInspect,
  onRevTest,
  onExportGLB,
  onToggleMute,
  onStartRace,
  onBackTitle,
}: ShowroomDockProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [tab, setTab] = useState<DockTab>('paint');

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-5">
      {/* Minimal Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBackTitle}
          className="pointer-events-auto min-h-[44px] px-4 bg-[rgba(11,13,18,0.88)] hover:bg-[rgba(22,26,36,0.95)] border border-white/15 rounded-sm text-xs font-display font-semibold tracking-[0.14em] uppercase text-white/90 cursor-pointer whitespace-nowrap"
        >
          Riva Corsa
        </button>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-[rgba(11,13,18,0.88)] hover:bg-[rgba(22,26,36,0.95)] border border-white/15 rounded-sm text-white/85 cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            data-start="true"
            onClick={onStartRace}
            className="min-h-[44px] px-5 bg-[#d92b2b] hover:bg-[#eb3535] text-white font-display font-bold tracking-[0.12em] text-xs uppercase flex items-center gap-2 rounded-sm cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Drive
          </button>
        </div>
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
      <div className="flex flex-col items-center w-full">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          className="pointer-events-auto mb-1.5 min-h-[34px] px-3.5 bg-[rgba(11,13,18,0.9)] border border-white/15 rounded-sm text-[11px] font-medium tracking-wider uppercase text-white/80 hover:text-white flex items-center gap-1.5 cursor-pointer"
        >
          {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {collapsed ? 'Show Controls' : 'Hide Controls'}
        </button>

        <div
          className="pointer-events-auto w-full max-w-[920px] bg-[rgba(11,13,18,0.92)] border border-white/15 rounded-sm transition-transform duration-200 overflow-hidden"
          style={{
            transform: collapsed ? 'translateY(calc(100% + 28px))' : 'translateY(0)',
          }}
        >
          {/* Compact Tab + Quick Actions Row */}
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10 overflow-x-auto">
            <div className="flex items-center gap-1 shrink-0">
              {([
                { id: 'paint', label: 'Finishes' },
                { id: 'camera', label: 'Cameras' },
                { id: 'env', label: 'Lighting' },
              ] as const).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`min-h-[36px] px-3 text-xs font-medium tracking-wide rounded-sm cursor-pointer whitespace-nowrap transition-colors ${
                    tab === item.id
                      ? 'bg-white text-[#0b0d12] font-semibold'
                      : 'text-white/70 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onToggleInspect}
                className={`min-h-[36px] px-3 text-xs font-medium flex items-center gap-1.5 rounded-sm border cursor-pointer whitespace-nowrap ${
                  inspectOpen
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                    : 'border-white/15 text-white/80 hover:text-white'
                }`}
              >
                <DoorOpen className="w-3.5 h-3.5" />
                {inspectOpen ? 'Close Aero' : 'Open Doors'}
              </button>

              <button
                type="button"
                onClick={onRevTest}
                className="min-h-[36px] px-3 text-xs font-medium flex items-center gap-1.5 rounded-sm border border-white/15 text-white/85 hover:bg-white/10 cursor-pointer whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                Rev V10
              </button>

              <button
                type="button"
                onClick={onExportGLB}
                disabled={exporting}
                className="min-h-[36px] px-3 text-xs font-medium flex items-center gap-1.5 rounded-sm border border-white/15 text-white/85 hover:bg-white/10 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                title="Export 3D model as .GLB for Blender"
              >
                <Download className="w-3.5 h-3.5" />
                {exporting ? 'Exporting' : 'Export GLB'}
              </button>
            </div>
          </div>

          {/* Active Tab Content */}
          <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-3">
            {tab === 'paint' && (
              <>
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                  <span className="text-[11px] uppercase tracking-wider text-white/45 shrink-0">Body</span>
                  {PAINT_FINISHES.map((p) => {
                    const active = p.id === paint.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onSelectPaint(p)}
                        aria-label={`Paint ${p.name}`}
                        title={p.name}
                        className={`min-w-[40px] min-h-[40px] rounded-sm border flex items-center justify-center cursor-pointer transition-transform ${
                          active ? 'border-white scale-105' : 'border-white/20 hover:border-white/60'
                        }`}
                        style={{ backgroundColor: p.swatch }}
                      />
                    );
                  })}
                  <span className="text-xs text-white/80 ml-1 whitespace-nowrap">{paint.name}</span>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto">
                  <span className="text-[11px] uppercase tracking-wider text-white/45 shrink-0">Wheels</span>
                  {WHEEL_FINISHES.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => onSelectWheel(w)}
                      className={`min-h-[38px] px-2.5 text-xs rounded-sm border cursor-pointer whitespace-nowrap ${
                        w.id === wheelFinish.id
                          ? 'bg-white/15 border-white text-white'
                          : 'border-white/15 text-white/70 hover:text-white'
                      }`}
                    >
                      {w.name}
                    </button>
                  ))}
                </div>
              </>
            )}

            {tab === 'camera' && (
              <div className="flex items-center gap-2 overflow-x-auto w-full">
                {CAM_PRESETS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectCamera(c.id)}
                    className="min-h-[40px] px-4 text-xs font-medium rounded-sm border border-white/15 bg-white/5 hover:bg-white/15 text-white/90 cursor-pointer whitespace-nowrap"
                  >
                    {c.label}
                  </button>
                ))}
                <span className="text-[11px] text-white/45 ml-auto hidden sm:inline">
                  Drag to orbit · Scroll / pinch to zoom
                </span>
              </div>
            )}

            {tab === 'env' && (
              <div className="flex items-center gap-2 overflow-x-auto w-full">
                {MOOD_PRESETS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMood(m)}
                    className={`min-h-[40px] px-4 text-xs font-medium rounded-sm border cursor-pointer whitespace-nowrap ${
                      m.id === mood.id
                        ? 'bg-white text-[#0b0d12] border-white font-semibold'
                        : 'border-white/15 text-white/80 hover:bg-white/10'
                    }`}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
