import { useCallback, useEffect, useRef, useState } from 'react';
import { GarageModal } from './components/GarageModal';
import { PastRacesModal } from './components/PastRacesModal';
import { PauseModal } from './components/PauseModal';
import { RaceHud } from './components/RaceHud';
import { ResultsModal } from './components/ResultsModal';
import { SettingsModal } from './components/SettingsModal';
import { TitleMenu } from './components/TitleMenu';
import { TouchControls } from './components/TouchControls';
import { TrackPreviewModal } from './components/TrackPreviewModal';
import { generateRandomSeed, getDailySeed } from './main/prng';
import {
  SceneEngine,
  type HudTelemetry,
  type RaceFinishPayload,
} from './main/SceneEngine';
import {
  clearRaceRecords,
  getPersonalBestForSeed,
  loadGarageConfig,
  loadImportedGhosts,
  loadRaceRecords,
  loadSettings,
  saveGarageConfig,
  saveImportedGhost,
  saveRaceRecord,
  saveSettings,
} from './main/storage';
import { generateTrack } from './main/trackGen';
import type {
  CameraMode,
  ControlInput,
  GameSettings,
  GameStateMode,
  GarageConfig,
  GhostRecording,
  MapMode,
  RaceRecord,
  TrackData,
} from './main/types';

type TitleSubModal =
  | null
  | { type: 'preview'; mode: MapMode }
  | { type: 'garage' }
  | { type: 'settings' }
  | { type: 'history' };

const CAMERA_CYCLE: CameraMode[] = ['chase', 'close', 'first-person'];

function getInitialTrack(): { track: TrackData; autostart: boolean } {
  if (typeof window === 'undefined') {
    return { track: generateTrack(getDailySeed(), 'daily'), autostart: false };
  }
  const params = new URLSearchParams(window.location.search);
  const urlSeed = params.get('seed')?.trim();
  const autostart = params.get('autostart') === '1';
  if (urlSeed) {
    return { track: generateTrack(urlSeed, 'seeded'), autostart };
  }
  return { track: generateTrack(getDailySeed(), 'daily'), autostart };
}

function getBestGhostForSeed(seed: string): GhostRecording | null {
  const imported = loadImportedGhosts()[seed];
  const pb = getPersonalBestForSeed(seed)?.ghost;
  if (imported && pb) {
    return imported.timeMs < pb.timeMs ? imported : pb;
  }
  return pb ?? imported ?? null;
}

export default function App() {
  const [{ track: initialTrack, autostart }] = useState(getInitialTrack);
  const [track, setTrack] = useState<TrackData>(initialTrack);
  const [gameState, setGameState] = useState<GameStateMode>(
    autostart ? 'playing' : 'title'
  );
  const [subModal, setSubModal] = useState<TitleSubModal>(null);
  const [garage, setGarage] = useState<GarageConfig>(() => loadGarageConfig());
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [records, setRecords] = useState<RaceRecord[]>(() => loadRaceRecords());
  const [cameraMode, setCameraMode] = useState<CameraMode>(
    () => loadSettings().defaultCamera
  );
  const [showGhost, setShowGhost] = useState<boolean>(
    () => loadSettings().showGhost
  );
  const [personalBestMs, setPersonalBestMs] = useState<number | null>(
    () => getPersonalBestForSeed(initialTrack.seed)?.timeMs ?? null
  );
  const [raceResult, setRaceResult] = useState<RaceFinishPayload | null>(null);
  const [previousBestOnFinish, setPreviousBestOnFinish] = useState<number | null>(
    null
  );
  const [checkpointBanner, setCheckpointBanner] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  const [telemetry, setTelemetry] = useState<HudTelemetry>({
    elapsedMs: 0,
    speed: 0,
    backwardSpeed: 0,
    frenzyMode: false,
    surface: 'asphalt',
    onTrack: true,
    drifting: false,
    grounded: true,
    tippedOver: false,
    gear: 1,
    gearBoost: false,
    rpmNorm: 0,
    checkpointIndex: 0,
    totalCheckpoints: initialTrack.checkpoints.length,
    progress: 0,
    countdown: 3,
  });

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SceneEngine | null>(null);
  const trackRef = useRef<TrackData>(track);
  const gameStateRef = useRef<GameStateMode>(gameState);
  const subModalRef = useRef<TitleSubModal>(subModal);
  const cameraModeRef = useRef<CameraMode>(cameraMode);
  const showGhostRef = useRef<boolean>(showGhost);
  const bannerTimerRef = useRef<number>(0);

  trackRef.current = track;
  gameStateRef.current = gameState;
  subModalRef.current = subModal;
  cameraModeRef.current = cameraMode;
  showGhostRef.current = showGhost;

  // Detect coarse pointer / touch capability
  useEffect(() => {
    const checkTouch = () => {
      const hasTouch =
        window.matchMedia?.('(pointer: coarse)').matches ||
        'ontouchstart' in window ||
        navigator.maxTouchPoints > 0;
      setIsTouchDevice(Boolean(hasTouch));
    };
    checkTouch();
    window.addEventListener('resize', checkTouch);
    return () => window.removeEventListener('resize', checkTouch);
  }, []);

  // Sync document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = gameState;
  }, [gameState]);

  const handleRaceFinish = useCallback((payload: RaceFinishPayload) => {
    const activeTrack = trackRef.current;
    const prevBest = getPersonalBestForSeed(activeTrack.seed)?.timeMs ?? null;
    setPreviousBestOnFinish(prevBest);

    const updated = saveRaceRecord({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      seed: activeTrack.seed,
      mode: activeTrack.mode,
      biome: activeTrack.biome,
      timeMs: payload.timeMs,
      dateIso: new Date().toISOString(),
      usedFrenzy: payload.usedFrenzy,
      maxSpeed: payload.maxSpeed,
      maxBackwardSpeed: payload.maxBackwardSpeed,
      ghost: payload.ghost,
    });
    setRecords(updated);
    const nextBest = getPersonalBestForSeed(activeTrack.seed)?.timeMs ?? null;
    setPersonalBestMs(nextBest);

    setRaceResult(payload);
    setGameState('gameover');
    document.body.dataset.state = 'gameover';
    engineRef.current?.setGameMode('gameover');
  }, []);

  const handleCheckpointPass = useCallback((idx: number) => {
    clearTimeout(bannerTimerRef.current);
    setCheckpointBanner(`Checkpoint ${idx + 1} Cleared`);
    bannerTimerRef.current = window.setTimeout(() => {
      setCheckpointBanner(null);
    }, 1100);
  }, []);

  // Mount SceneEngine once
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const initialGhost = getBestGhostForSeed(initialTrack.seed);
    const engine = new SceneEngine(
      container,
      initialTrack,
      loadGarageConfig(),
      loadSettings(),
      {
        onHudUpdate: (hud) => setTelemetry(hud),
        onRaceFinish: handleRaceFinish,
        onCheckpointPass: handleCheckpointPass,
        onContextLost: (lost) => setContextLost(lost),
      }
    );
    engine.setGhostRecording(initialGhost);
    engine.setGameMode(autostart ? 'playing' : 'title');
    engineRef.current = engine;

    return () => {
      clearTimeout(bannerTimerRef.current);
      engine.dispose();
      engineRef.current = null;
    };
  }, [autostart, handleCheckpointPass, handleRaceFinish, initialTrack]);

  const switchTrack = useCallback((nextTrack: TrackData) => {
    setTrack(nextTrack);
    const best = getPersonalBestForSeed(nextTrack.seed)?.timeMs ?? null;
    setPersonalBestMs(best);
    const ghost = getBestGhostForSeed(nextTrack.seed);
    engineRef.current?.loadTrack(nextTrack, ghost);
  }, []);

  const startRace = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setSubModal(null);
    setRaceResult(null);
    setCheckpointBanner(null);
    engineRef.current?.unlockAudio();
    engineRef.current?.setGhostRecording(
      getBestGhostForSeed(trackRef.current.seed)
    );
    engineRef.current?.resetRun();
    engineRef.current?.setGameMode('playing');
    setGameState('playing');
    document.body.dataset.state = 'playing';
  }, []);

  const restartRace = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setRaceResult(null);
    setCheckpointBanner(null);
    engineRef.current?.unlockAudio();
    engineRef.current?.setGhostRecording(
      getBestGhostForSeed(trackRef.current.seed)
    );
    engineRef.current?.resetRun();
    engineRef.current?.setGameMode('playing');
    setGameState('playing');
    document.body.dataset.state = 'playing';
  }, []);

  const recoverCheckpoint = useCallback(() => {
    engineRef.current?.recoverCheckpoint();
  }, []);

  const cycleCamera = useCallback(() => {
    const idx = CAMERA_CYCLE.indexOf(cameraModeRef.current);
    const next = CAMERA_CYCLE[(idx + 1) % CAMERA_CYCLE.length];
    setCameraMode(next);
    engineRef.current?.setCameraMode(next);
  }, []);

  const toggleGhost = useCallback(() => {
    const next = !showGhostRef.current;
    setShowGhost(next);
    engineRef.current?.setShowGhost(next);
    const nextSettings = { ...loadSettings(), showGhost: next };
    setSettings(nextSettings);
    saveSettings(nextSettings);
  }, []);

  const openPause = useCallback(() => {
    if (gameStateRef.current !== 'playing') return;
    setGameState('paused');
    document.body.dataset.state = 'paused';
    engineRef.current?.setGameMode('paused');
  }, []);

  const resumeRace = useCallback(() => {
    setGameState('playing');
    document.body.dataset.state = 'playing';
    engineRef.current?.setGameMode('playing');
  }, []);

  const returnToMenu = useCallback(() => {
    setRaceResult(null);
    setSubModal(null);
    engineRef.current?.resetRun();
    engineRef.current?.setGameMode('title');
    setGameState('title');
    document.body.dataset.state = 'title';
  }, []);

  // Global keyboard shortcuts (R, F/Backspace, C, G, Esc, Enter/Space on title)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if (e.code === 'Escape') {
        e.preventDefault();
        if (gameStateRef.current === 'playing') {
          openPause();
        } else if (gameStateRef.current === 'paused') {
          resumeRace();
        } else if (gameStateRef.current === 'title' && subModalRef.current) {
          setSubModal(null);
        }
        return;
      }

      if (isInput) return;

      if (gameStateRef.current === 'title' && !subModalRef.current) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          startRace();
        }
        return;
      }

      if (gameStateRef.current === 'playing') {
        if (e.code === 'KeyR') {
          e.preventDefault();
          recoverCheckpoint();
        } else if (e.code === 'KeyF' || e.code === 'Backspace') {
          e.preventDefault();
          restartRace();
        } else if (e.code === 'KeyC') {
          e.preventDefault();
          cycleCamera();
        } else if (e.code === 'KeyG') {
          e.preventDefault();
          toggleGhost();
        }
      } else if (gameStateRef.current === 'paused') {
        if (e.code === 'KeyF' || e.code === 'Backspace') {
          e.preventDefault();
          restartRace();
        } else if (e.code === 'KeyR') {
          e.preventDefault();
          resumeRace();
          recoverCheckpoint();
        } else if (e.code === 'KeyC') {
          e.preventDefault();
          cycleCamera();
        } else if (e.code === 'KeyG') {
          e.preventDefault();
          toggleGhost();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    cycleCamera,
    openPause,
    recoverCheckpoint,
    restartRace,
    resumeRace,
    startRace,
    toggleGhost,
  ]);

  const handleOpenMode = (mode: MapMode) => {
    if (mode === 'daily') {
      const daily = generateTrack(getDailySeed(), 'daily');
      switchTrack(daily);
    } else if (mode === 'random') {
      const rnd = generateTrack(generateRandomSeed(), 'random');
      switchTrack(rnd);
    }
    setSubModal({ type: 'preview', mode });
  };

  const handleGenerateRandom = () => {
    const rnd = generateTrack(generateRandomSeed(), 'random');
    switchTrack(rnd);
  };

  const handleApplySeed = (seed: string) => {
    const seeded = generateTrack(seed, 'seeded');
    switchTrack(seeded);
  };

  const handleSwitchDaily = () => {
    const daily = generateTrack(getDailySeed(), 'daily');
    switchTrack(daily);
  };

  const handleGarageChange = (next: GarageConfig) => {
    setGarage(next);
    saveGarageConfig(next);
    engineRef.current?.setGarageConfig(next);
  };

  const handleSettingsChange = (next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    setCameraMode(next.defaultCamera);
    setShowGhost(next.showGhost);
    engineRef.current?.setCameraMode(next.defaultCamera);
    engineRef.current?.setSettings(next);
  };

  const handleImportGhost = (ghost: GhostRecording) => {
    saveImportedGhost(ghost);
    const seeded = generateTrack(ghost.seed, 'seeded');
    switchTrack(seeded);
    startRace();
  };

  const handleTouchInput = (partial: Partial<ControlInput>) => {
    engineRef.current?.setTouchInput(partial);
  };

  const showTouchControls =
    gameState === 'playing' &&
    (settings.touchControls === 'on' ||
      (settings.touchControls === 'auto' && isTouchDevice));

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-950">
      {/* Dedicated Isolated WebGL Canvas Container */}
      <div ref={canvasMountRef} className="fixed inset-0" />

      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 text-slate-100 p-6">
          <div className="max-w-sm text-center">
            <h2 className="font-display text-xl font-bold">
              Graphics Context Paused
            </h2>
            <p className="text-sm text-slate-300 mt-2">
              Restoring WebGL rendering context...
            </p>
          </div>
        </div>
      )}

      {/* Title Screen */}
      {gameState === 'title' && (
        <TitleMenu
          currentTrack={track}
          personalBestMs={personalBestMs}
          onRaceNow={startRace}
          onOpenMode={handleOpenMode}
          onOpenGarage={() => setSubModal({ type: 'garage' })}
          onOpenSettings={() => setSubModal({ type: 'settings' })}
          onOpenHistory={() => setSubModal({ type: 'history' })}
        />
      )}

      {/* Title Sub-Modals */}
      {gameState === 'title' && subModal?.type === 'preview' && (
        <TrackPreviewModal
          mode={subModal.mode}
          track={track}
          personalBestMs={personalBestMs}
          onGenerateRandom={handleGenerateRandom}
          onApplySeed={handleApplySeed}
          onSwitchDaily={handleSwitchDaily}
          onStartRace={startRace}
          onClose={() => setSubModal(null)}
        />
      )}

      {gameState === 'title' && subModal?.type === 'garage' && (
        <GarageModal
          config={garage}
          onChange={handleGarageChange}
          onClose={() => setSubModal(null)}
        />
      )}

      {gameState === 'title' && subModal?.type === 'settings' && (
        <SettingsModal
          settings={settings}
          onChange={handleSettingsChange}
          onClose={() => setSubModal(null)}
        />
      )}

      {gameState === 'title' && subModal?.type === 'history' && (
        <PastRacesModal
          records={records}
          onPlaySeed={(seed) => {
            switchTrack(generateTrack(seed, 'seeded'));
            startRace();
          }}
          onImportGhost={handleImportGhost}
          onClearHistory={() => {
            clearRaceRecords();
            setRecords([]);
            setPersonalBestMs(null);
          }}
          onClose={() => setSubModal(null)}
        />
      )}

      {/* Active Race HUD */}
      {gameState === 'playing' && (
        <>
          <RaceHud
            telemetry={telemetry}
            seed={track.seed}
            personalBestMs={personalBestMs}
            cameraMode={cameraMode}
            showGhost={showGhost}
            speedUnit={settings.speedUnit}
            checkpointBanner={checkpointBanner}
            onRecover={recoverCheckpoint}
            onRestart={restartRace}
            onCycleCamera={cycleCamera}
            onToggleGhost={toggleGhost}
            onPause={openPause}
          />
          {showTouchControls && (
            <TouchControls onInputChange={handleTouchInput} />
          )}
        </>
      )}

      {/* Pause Modal */}
      {gameState === 'paused' && (
        <PauseModal
          seed={track.seed}
          cameraMode={cameraMode}
          showGhost={showGhost}
          onResume={resumeRace}
          onRestart={restartRace}
          onRecover={() => {
            resumeRace();
            recoverCheckpoint();
          }}
          onCycleCamera={cycleCamera}
          onToggleGhost={toggleGhost}
          onMainMenu={returnToMenu}
        />
      )}

      {/* Post-Race Results Modal */}
      {gameState === 'gameover' && raceResult && (
        <ResultsModal
          seed={track.seed}
          result={raceResult}
          previousBestMs={previousBestOnFinish}
          onRetry={restartRace}
          onGenerateAnother={() => {
            const next = generateTrack(generateRandomSeed(), 'random');
            switchTrack(next);
            startRace();
          }}
          onMainMenu={returnToMenu}
        />
      )}
    </div>
  );
}
