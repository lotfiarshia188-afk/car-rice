/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GamePhase,
  HudSnapshot,
  MOOD_PRESETS,
  MoodPreset,
  PAINT_FINISHES,
  PaintFinish,
  RaceResult,
  ShowroomCameraPreset,
  WHEEL_FINISHES,
  WheelFinish,
} from './game/types';
import { REDLINE_RPM, TOTAL_LAPS, loadSavedRecords } from './game/physics';
import { EngineAudio } from './audio/engineAudio';
import { RacingEngine } from './scene/RacingEngine';
import { TitleScreen } from './components/TitleScreen';
import { ShowroomDock } from './components/ShowroomDock';
import { HudOverlay, formatRaceTime } from './components/HudOverlay';
import { FinishModal, PauseModal } from './components/StatusModal';

const INITIAL_HUD: HudSnapshot = {
  speedKmh: 0,
  rpm: 1050,
  redlineRpm: REDLINE_RPM,
  gear: 1,
  turboBoost: 0,
  nitro: 100,
  boosting: false,
  drifting: false,
  driftCurrent: 0,
  driftTotal: 0,
  lap: 1,
  totalLaps: TOTAL_LAPS,
  position: 4,
  totalCars: 4,
  lapTimeMs: 0,
  bestLapMs: null,
  totalTimeMs: 0,
  autoGearbox: true,
  wrongWay: false,
  countdownSec: 3,
  offTrack: false,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingEngine | null>(null);
  const audioRef = useRef<EngineAudio | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const touchStateRef = useRef({
    steer: 0,
    throttle: false,
    brake: false,
    drift: false,
    boost: false,
  });

  const [phase, setPhase] = useState<GamePhase>('title');
  const phaseRef = useRef<GamePhase>('title');
  phaseRef.current = phase;

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [paint, setPaint] = useState<PaintFinish>(PAINT_FINISHES[0]);
  const [wheelFinish, setWheelFinish] = useState<WheelFinish>(WHEEL_FINISHES[0]);
  const [mood, setMood] = useState<MoodPreset>(MOOD_PRESETS[0]);
  const [inspectOpen, setInspectOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [raceResult, setRaceResult] = useState<RaceResult | null>(null);
  const [bestLapFormatted, setBestLapFormatted] = useState<string | null>(() => {
    const rec = loadSavedRecords();
    return rec.bestLapMs ? formatRaceTime(rec.bestLapMs) : null;
  });

  const syncCombinedInput = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const keys = keysRef.current;
    const t = touchStateRef.current;

    const kGas = keys.has('KeyW') || keys.has('ArrowUp');
    const kBrake = keys.has('KeyS') || keys.has('ArrowDown');
    const kLeft = keys.has('KeyA') || keys.has('ArrowLeft');
    const kRight = keys.has('KeyD') || keys.has('ArrowRight');
    const kDrift = keys.has('Space');
    const kBoost = keys.has('ShiftLeft') || keys.has('ShiftRight');

    const steer = t.steer !== 0 ? t.steer : (kRight ? 1 : 0) - (kLeft ? 1 : 0);
    engine.setInput({
      throttle: kGas || t.throttle ? 1 : 0,
      brake: kBrake || t.brake ? 1 : 0,
      steer,
      handbrake: kDrift || t.drift,
      boost: kBoost || t.boost,
    });
  }, []);

  const clearInputs = useCallback(() => {
    keysRef.current.clear();
    touchStateRef.current = {
      steer: 0,
      throttle: false,
      brake: false,
      drift: false,
      boost: false,
    };
    syncCombinedInput();
  }, [syncCombinedInput]);

  const handleStartRace = useCallback(() => {
    clearInputs();
    (document.activeElement as HTMLElement | null)?.blur?.();
    audioRef.current?.unlock();
    audioRef.current?.playMechanicalClick(1.1);
    setRaceResult(null);
    setInspectOpen(false);
    setPhase('playing');
    engineRef.current?.startNewRace();
  }, [clearInputs]);

  const handleOpenShowroom = useCallback(() => {
    clearInputs();
    (document.activeElement as HTMLElement | null)?.blur?.();
    audioRef.current?.unlock();
    setPhase('showroom');
    engineRef.current?.setPhase('showroom');
  }, [clearInputs]);

  const handlePause = useCallback(() => {
    if (phaseRef.current === 'playing') {
      clearInputs();
      setPhase('paused');
      engineRef.current?.setPhase('paused');
    } else if (phaseRef.current === 'paused') {
      clearInputs();
      setPhase('playing');
      engineRef.current?.setPhase('playing');
    }
  }, [clearInputs]);

  const handleBackTitle = useCallback(() => {
    clearInputs();
    setInspectOpen(false);
    setPhase('title');
    engineRef.current?.setPhase('title');
  }, [clearInputs]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audioRef.current?.setMuted(next);
      return next;
    });
  }, []);

  // Mount Three.js engine & audio once in isolated ref container
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const audio = new EngineAudio();
    audioRef.current = audio;

    const engine = new RacingEngine(container, audio, {
      onHudUpdate: (snap) => setHud(snap),
      onRaceFinish: (result) => {
        setRaceResult(result);
        setPhase('gameover');
        const rec = loadSavedRecords();
        setBestLapFormatted(rec.bestLapMs ? formatRaceTime(rec.bestLapMs) : null);
      },
      onContextLost: () => setContextLost(true),
    });
    engineRef.current = engine;

    // Support ?autostart=1 for instant play testing & deep links
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      setPhase('playing');
      engine.startNewRace();
    } else {
      document.body.dataset.state = 'title';
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  // Unified Keyboard & Focus-Loss Hygiene
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.repeat) return;
      audioRef.current?.unlock();

      const cur = phaseRef.current;
      if (cur === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        handleStartRace();
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (cur === 'playing' || cur === 'paused') {
          handlePause();
        }
        return;
      }

      if (e.code === 'KeyM') {
        handleToggleMute();
        return;
      }

      if (cur === 'playing') {
        if (e.code === 'KeyC') {
          engineRef.current?.cycleCameraMode();
          return;
        }
        if (e.code === 'KeyE') {
          engineRef.current?.queueShift(1);
          return;
        }
        if (e.code === 'KeyQ') {
          engineRef.current?.queueShift(-1);
          return;
        }
      }

      keysRef.current.add(e.code);
      syncCombinedInput();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
      syncCombinedInput();
    };

    const onBlur = () => clearInputs();
    const onVisibility = () => {
      if (document.hidden) clearInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [clearInputs, handlePause, handleStartRace, handleToggleMute, syncCombinedInput]);

  const handleSelectPaint = (p: PaintFinish) => {
    setPaint(p);
    engineRef.current?.setPaintFinish(p);
  };

  const handleSelectWheel = (w: WheelFinish) => {
    setWheelFinish(w);
    engineRef.current?.setWheelFinish(w);
  };

  const handleSelectMood = (m: MoodPreset) => {
    setMood(m);
    engineRef.current?.applyMood(m);
  };

  const handleSelectCamera = (c: ShowroomCameraPreset) => {
    engineRef.current?.setShowroomCamera(c);
  };

  const handleToggleInspect = () => {
    setInspectOpen((prev) => {
      const next = !prev;
      engineRef.current?.setInspectOpen(next);
      return next;
    });
  };

  const handleExportGLB = async () => {
    if (!engineRef.current || exporting) return;
    setExporting(true);
    try {
      await engineRef.current.exportBlenderGLB();
    } catch {
      // ignore export error
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b0d12]">
      {/* Isolated WebGL mount container */}
      <div
        ref={mountRef}
        data-testid="webgl-canvas-container"
        className="fixed inset-0 w-full h-full"
      />

      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0d12] p-6 text-center">
          <div className="max-w-sm">
            <h2 className="font-display text-2xl font-bold text-white mb-2">
              Graphics Context Lost
            </h2>
            <p className="text-sm text-white/65 mb-5">
              Reload the page to restore the 3D scene.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-6 bg-[#d92b2b] text-white text-xs font-display font-bold tracking-widest uppercase rounded-sm cursor-pointer"
            >
              Reload
            </button>
          </div>
        </div>
      )}

      {phase === 'title' && (
        <TitleScreen
          bestLapFormatted={bestLapFormatted}
          onStartRace={handleStartRace}
          onOpenShowroom={handleOpenShowroom}
        />
      )}

      {phase === 'showroom' && (
        <ShowroomDock
          paint={paint}
          wheelFinish={wheelFinish}
          mood={mood}
          inspectOpen={inspectOpen}
          muted={muted}
          exporting={exporting}
          onSelectPaint={handleSelectPaint}
          onSelectWheel={handleSelectWheel}
          onSelectMood={handleSelectMood}
          onSelectCamera={handleSelectCamera}
          onToggleInspect={handleToggleInspect}
          onRevTest={() => audioRef.current?.triggerShowroomRev()}
          onExportGLB={() => void handleExportGLB()}
          onToggleMute={handleToggleMute}
          onStartRace={handleStartRace}
          onBackTitle={handleBackTitle}
        />
      )}

      {phase === 'playing' && (
        <HudOverlay
          hud={hud}
          muted={muted}
          onToggleMute={handleToggleMute}
          onCycleCamera={() => engineRef.current?.cycleCameraMode()}
          onOpenShowroom={handleOpenShowroom}
          onPause={handlePause}
          onTouchSteer={(dir) => {
            audioRef.current?.unlock();
            touchStateRef.current.steer = dir;
            syncCombinedInput();
          }}
          onTouchThrottle={(down) => {
            audioRef.current?.unlock();
            touchStateRef.current.throttle = down;
            syncCombinedInput();
          }}
          onTouchBrake={(down) => {
            audioRef.current?.unlock();
            touchStateRef.current.brake = down;
            syncCombinedInput();
          }}
          onTouchDrift={(down) => {
            audioRef.current?.unlock();
            touchStateRef.current.drift = down;
            syncCombinedInput();
          }}
          onTouchBoost={(down) => {
            audioRef.current?.unlock();
            touchStateRef.current.boost = down;
            syncCombinedInput();
          }}
          onShift={(dir) => {
            audioRef.current?.unlock();
            engineRef.current?.queueShift(dir);
          }}
        />
      )}

      {phase === 'paused' && (
        <PauseModal
          onResume={handlePause}
          onRestart={handleStartRace}
          onShowroom={handleOpenShowroom}
          onTitle={handleBackTitle}
        />
      )}

      {phase === 'gameover' && raceResult && (
        <FinishModal
          result={raceResult}
          onRaceAgain={handleStartRace}
          onShowroom={handleOpenShowroom}
        />
      )}
    </div>
  );
}
