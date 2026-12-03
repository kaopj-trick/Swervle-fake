import { Camera, Eye, EyeOff, Pause, RotateCcw, Undo2 } from 'lucide-react';
import type { HudTelemetry } from '../main/SceneEngine';
import type { CameraMode } from '../main/types';
import { formatRaceTime } from '../main/storage';

interface RaceHudProps {
  telemetry: HudTelemetry;
  seed: string;
  personalBestMs: number | null;
  cameraMode: CameraMode;
  showGhost: boolean;
  activeGhostCount?: number;
  activeGhostTarget?: string | null;
  speedUnit: 'u' | 'kmh';
  checkpointBanner: string | null;
  onRecover: () => void;
  onRestart: () => void;
  onCycleCamera: () => void;
  onToggleGhost: () => void;
  onPause: () => void;
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase',
  close: 'Close',
  'first-person': 'Cockpit',
};

export function RaceHud({
  telemetry,
  seed,
  personalBestMs,
  cameraMode,
  showGhost,
  activeGhostCount = 0,
  activeGhostTarget = null,
  speedUnit,
  checkpointBanner,
  onRecover,
  onRestart,
  onCycleCamera,
  onToggleGhost,
  onPause,
}: RaceHudProps) {
  const displaySpeed =
    speedUnit === 'kmh'
      ? Math.round(telemetry.speed * 2.2)
      : Math.round(telemetry.speed);
  const unitLabel = speedUnit === 'kmh' ? 'KM/H' : 'SPD';

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 md:p-5">
      {/* Top Track Progress Line */}
      <div className="fixed top-0 left-0 right-0 h-1 bg-slate-900/60">
        <div
          className="h-full bg-amber-400 transition-transform duration-100 origin-left"
          style={{
            transform: `scaleX(${Math.max(0, Math.min(1, telemetry.progress))})`,
          }}
        />
      </div>

      {/* Top Row: Telemetry Left, Utility Controls Right */}
      <div className="flex items-start justify-between gap-2">
        {/* Top-Left Timing & Checkpoint Cluster */}
        <div
          className="px-2.5 sm:px-4 py-1.5 sm:py-2.5 rounded-lg bg-slate-950/84 border border-slate-700/75 shadow-lg shrink-0"
          data-testid="hud-timing"
        >
          <div className="flex items-baseline gap-2 sm:gap-3">
            <span
              className="font-mono-tabular text-lg sm:text-2xl md:text-3xl font-bold text-slate-50 tracking-tight whitespace-nowrap"
              data-testid="hud-timer"
            >
              {formatRaceTime(telemetry.elapsedMs)}
            </span>
            <span
              className="font-mono-tabular text-xs sm:text-sm font-bold text-amber-400 whitespace-nowrap"
              data-testid="hud-checkpoint"
            >
              CP {telemetry.checkpointIndex}/{telemetry.totalCheckpoints}
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-slate-300">
            <span className="font-mono-tabular truncate max-w-[130px] sm:max-w-none">{seed}</span>
            {personalBestMs !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular text-emerald-400 whitespace-nowrap">
                  Best {formatRaceTime(personalBestMs)}
                </span>
              </>
            )}
            {showGhost && activeGhostCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className="font-mono-tabular text-cyan-300 whitespace-nowrap"
                  data-testid="hud-ghost-count"
                >
                  {activeGhostTarget
                    ? `vs ${activeGhostTarget}`
                    : `${activeGhostCount} ${activeGhostCount === 1 ? 'Ghost' : 'Ghosts'}`}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Center Transient Checkpoint Notification */}
        {checkpointBanner && (
          <div className="hidden sm:block px-4 py-1.5 rounded-md bg-emerald-600/90 text-white font-display font-bold text-sm tracking-wide shadow-lg">
            {checkpointBanner}
          </div>
        )}

        {/* Pre-Race Countdown Overlay */}
        {telemetry.countdown !== null && (
          <div
            className="fixed inset-0 pointer-events-none flex flex-col items-center justify-center z-10"
            data-testid="race-countdown"
            data-countdown={String(telemetry.countdown)}
            aria-live="polite"
          >
            <div className="px-7 py-4 sm:px-9 sm:py-5 rounded-2xl bg-slate-950/88 border-2 border-slate-700/80 shadow-2xl flex flex-col items-center gap-2">
              <div className="flex items-center gap-2.5" aria-hidden="true">
                {[3, 2, 1].map((step) => {
                  const isGo = telemetry.countdown === 'GO';
                  const lit =
                    isGo ||
                    (typeof telemetry.countdown === 'number' &&
                      telemetry.countdown <= step);
                  return (
                    <span
                      key={step}
                      className={`w-3.5 h-3.5 rounded-full border transition-colors ${
                        isGo
                          ? 'bg-emerald-400 border-emerald-200'
                          : lit
                            ? 'bg-amber-400 border-amber-200'
                            : 'bg-slate-800 border-slate-700'
                      }`}
                    />
                  );
                })}
              </div>
              <span
                className={`font-display text-6xl sm:text-8xl font-black leading-none tracking-tight tabular-nums ${
                  telemetry.countdown === 'GO'
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
                style={{
                  textShadow: '0 4px 18px rgba(2, 6, 23, 0.9)',
                }}
              >
                {telemetry.countdown === 'GO' ? 'GO!' : telemetry.countdown}
              </span>
              <span className="text-[11px] sm:text-xs font-display font-bold uppercase tracking-[0.26em] text-slate-300">
                {telemetry.countdown === 'GO' ? 'FULL THROTTLE' : 'GET READY'}
              </span>
            </div>
          </div>
        )}

        {/* Top-Right Utility Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5 pointer-events-auto shrink-0">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRecover();
            }}
            title="Recover to last checkpoint (R)"
            aria-label="Recover checkpoint (R)"
            className="flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:h-auto sm:px-2.5 sm:py-2 rounded-lg bg-slate-950/84 hover:bg-slate-800 border border-slate-700/75 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Undo2 className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            <span className="hidden md:inline">Recover [R]</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            title="Restart race (F)"
            aria-label="Restart race (F)"
            className="flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:h-auto sm:px-2.5 sm:py-2 rounded-lg bg-slate-950/84 hover:bg-slate-800 border border-slate-700/75 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
            <span className="hidden md:inline">Restart [F]</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            title="Change camera (C)"
            aria-label={`Camera: ${CAMERA_LABELS[cameraMode]} (C)`}
            className="flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:h-auto sm:px-2.5 sm:py-2 rounded-lg bg-slate-950/84 hover:bg-slate-800 border border-slate-700/75 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span className="hidden md:inline">{CAMERA_LABELS[cameraMode]} [C]</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleGhost();
            }}
            title="Toggle ghost (G)"
            aria-label={`Ghost ${showGhost ? 'On' : 'Off'} (G)`}
            className="flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:h-auto sm:px-2.5 sm:py-2 rounded-lg bg-slate-950/84 hover:bg-slate-800 border border-slate-700/75 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            {showGhost ? (
              <Eye className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            ) : (
              <EyeOff className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            )}
            <span className="hidden md:inline">
              Ghost {showGhost ? 'On' : 'Off'} [G]
            </span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            title="Open menu (Esc)"
            aria-label="Open menu (Esc)"
            className="flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:h-auto sm:px-2.5 sm:py-2 rounded-lg bg-slate-950/84 hover:bg-slate-800 border border-slate-700/75 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Pause className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Menu</span>
          </button>
        </div>
      </div>

      {/* Bottom Row: Frenzy, Gear & Speedometer Readout */}
      <div className="flex items-end justify-end">
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            {telemetry.gearBoost && (
              <div
                data-testid="hud-gear-boost"
                className="hidden sm:block px-2.5 py-1 rounded-md text-xs font-display font-bold tracking-wider bg-amber-400 text-slate-950 border border-amber-200 shadow-lg"
              >
                SHIFT BOOST
              </div>
            )}

            {/* Physics-backed Frenzy Mode Indicator (also shows Shift Boost cleanly on narrow mobile) */}
            <div
              data-testid="frenzy-indicator"
              data-frenzy={telemetry.frenzyMode ? 'active' : 'inactive'}
              className={`px-2.5 sm:px-3 py-1 rounded-md text-[11px] sm:text-xs font-display font-bold tracking-wider transition-colors border ${
                telemetry.frenzyMode
                  ? 'bg-cyan-500 text-slate-950 border-cyan-300 shadow-lg'
                  : telemetry.gearBoost
                    ? 'bg-amber-400 sm:bg-slate-950/75 text-slate-950 sm:text-slate-400 border-amber-200 sm:border-slate-800 shadow-lg sm:shadow-none'
                    : 'bg-slate-950/75 text-slate-400 border-slate-800'
              }`}
            >
              {telemetry.frenzyMode ? (
                <>
                  <span className="sm:hidden">FRENZY · 2X REV</span>
                  <span className="hidden sm:inline">FRENZY MODE · 2X REVERSE ACTIVE</span>
                </>
              ) : (
                <>
                  <span className="sm:hidden">
                    {telemetry.gearBoost ? 'SHIFT BOOST' : 'FRENZY (REV > 30)'}
                  </span>
                  <span className="hidden sm:inline">FRENZY READY (REV &gt; 30)</span>
                </>
              )}
            </div>
          </div>

          <div className="px-3 py-2 sm:px-4 sm:py-2.5 rounded-lg bg-slate-950/84 border border-slate-700/75 shadow-lg flex items-center gap-2.5 sm:gap-3.5">
            {/* Automatic 7-Speed Gear Box Readout */}
            <div className="flex flex-col items-center justify-center pr-2.5 sm:pr-3 border-r border-slate-700/70">
              <span className="text-[10px] font-semibold tracking-wider text-slate-400 leading-none">
                GEAR
              </span>
              <span
                data-testid="hud-gear"
                data-gear={telemetry.gear}
                className={`font-mono-tabular text-2xl md:text-3xl font-bold leading-none mt-1 ${
                  telemetry.frenzyMode
                    ? 'text-cyan-400'
                    : telemetry.gearBoost
                      ? 'text-amber-400'
                      : 'text-slate-100'
                }`}
              >
                {telemetry.backwardSpeed > 1.2 ? 'R' : telemetry.gear}
              </span>
            </div>

            <div className="flex flex-col items-end">
              <span
                className="font-mono-tabular text-3xl md:text-4xl font-bold text-slate-50 leading-none"
                data-testid="hud-speed"
                data-tipped={telemetry.tippedOver ? 'true' : 'false'}
              >
                {displaySpeed}
              </span>
              <div className="w-24 h-1 rounded-full bg-slate-800 overflow-hidden mt-1.5">
                <div
                  className={`h-full transition-transform duration-75 origin-left ${
                    telemetry.gearBoost
                      ? 'bg-amber-400'
                      : telemetry.frenzyMode
                        ? 'bg-cyan-400'
                        : 'bg-emerald-400'
                  }`}
                  style={{
                    transform: `scaleX(${Math.max(0.08, Math.min(1, telemetry.rpmNorm))})`,
                  }}
                />
              </div>
              <span className="text-[11px] font-semibold tracking-wider text-slate-400 mt-1">
                {unitLabel} ·{' '}
                <span
                  className={
                    telemetry.surface === 'ice'
                      ? 'text-sky-400'
                      : telemetry.surface === 'dirt'
                        ? 'text-amber-400'
                        : 'text-slate-200'
                  }
                >
                  {telemetry.surface.toUpperCase()}
                </span>
                {telemetry.tippedOver
                  ? ' · TIPPED'
                  : telemetry.drifting && telemetry.grounded
                    ? ' · DRIFT'
                    : !telemetry.grounded
                      ? ' · AIR (W/S PITCH · A/D ROLL)'
                      : ''}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
