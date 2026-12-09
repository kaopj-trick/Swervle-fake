import {
  ArrowLeft,
  Camera,
  Ghost,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { ReplayTelemetry } from '../main/SceneEngine';
import { formatRaceTime } from '../main/storage';
import type { CameraMode, GhostRecording } from '../main/types';

interface ReplayHudProps {
  ghost: GhostRecording;
  replay: ReplayTelemetry;
  cameraMode: CameraMode;
  speedUnit: 'u' | 'kmh';
  onTogglePlay: () => void;
  onSeek: (timeMs: number) => void;
  onRestart: () => void;
  onChangeSpeed: (speed: number) => void;
  onCycleCamera: () => void;
  onRaceGhost: () => void;
  onExit: () => void;
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase',
  close: 'Close',
  'first-person': 'Cockpit',
};

const SPEED_OPTIONS = [0.5, 1, 2] as const;

interface KeyCapProps {
  label: string;
  subLabel?: string;
  active: boolean;
  tone: 'throttle' | 'reverse' | 'frenzy' | 'steer' | 'handbrake';
  wide?: boolean;
  testId: string;
}

function KeyCap({
  label,
  subLabel,
  active,
  tone,
  wide = false,
  testId,
}: KeyCapProps) {
  const activeClasses =
    tone === 'frenzy'
      ? 'bg-cyan-400 text-slate-950 border-cyan-200 shadow-lg translate-y-[1px]'
      : tone === 'reverse'
        ? 'bg-rose-500 text-white border-rose-300 shadow-lg translate-y-[1px]'
        : tone === 'steer'
          ? 'bg-sky-400 text-slate-950 border-sky-200 shadow-lg translate-y-[1px]'
          : 'bg-amber-400 text-slate-950 border-amber-200 shadow-lg translate-y-[1px]';

  return (
    <div
      data-testid={testId}
      data-active={active ? 'true' : 'false'}
      aria-label={`${label} key ${active ? 'pressed' : 'released'}`}
      className={`select-none flex flex-col items-center justify-center rounded-lg border font-display transition-all duration-75 ${
        wide
          ? 'px-2.5 sm:px-5 h-9 sm:h-12 min-w-[62px] sm:min-w-[96px]'
          : 'w-9 h-9 sm:w-12 sm:h-12'
      } ${
        active
          ? activeClasses
          : 'bg-slate-900/90 text-slate-400 border-slate-700/80'
      }`}
    >
      <span className="text-xs sm:text-base font-extrabold leading-none tracking-wide">
        {label}
      </span>
      {subLabel && (
        <span
          className={`text-[8px] sm:text-[9px] font-bold tracking-wider leading-none mt-0.5 sm:mt-1 ${
            active ? 'opacity-85' : 'text-slate-500'
          }`}
        >
          {subLabel}
        </span>
      )}
    </div>
  );
}

export function ReplayHud({
  ghost,
  replay,
  cameraMode,
  speedUnit,
  onTogglePlay,
  onSeek,
  onRestart,
  onChangeSpeed,
  onCycleCamera,
  onRaceGhost,
  onExit,
}: ReplayHudProps) {
  const displaySpeed =
    speedUnit === 'kmh'
      ? Math.round(replay.speed * 2.2)
      : Math.round(replay.speed);
  const unitLabel = speedUnit === 'kmh' ? 'KM/H' : 'SPD';
  const driverLabel = ghost.label?.trim() || 'Ghost Driver';

  return (
    <div
      className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-4 md:p-5"
      data-testid="replay-hud"
    >
      {/* Top Track Progress Line */}
      <div className="fixed top-0 left-0 right-0 h-1 bg-slate-900/60">
        <div
          className="h-full bg-cyan-400 transition-transform duration-75 origin-left"
          style={{
            transform: `scaleX(${Math.max(0, Math.min(1, replay.progress))})`,
          }}
        />
      </div>

      {/* Top Row: Driver Banner + Replay Actions */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="px-3 sm:px-4 py-2 sm:py-2.5 rounded-lg bg-slate-950/88 border border-slate-700/80 shadow-lg">
          <div className="flex items-center gap-2">
            <span
              className="w-3 h-3 rounded-full border border-white/30 shrink-0"
              style={{ backgroundColor: ghost.carColor || '#06B6D4' }}
              aria-hidden="true"
            />
            <span className="text-[11px] font-display font-bold uppercase tracking-wider text-cyan-300">
              Ghost Replay
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span
              className="text-sm sm:text-base font-bold text-slate-50 truncate max-w-[160px] sm:max-w-[260px]"
              data-testid="replay-driver-name"
            >
              {driverLabel}
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-slate-300 font-mono-tabular">
            <span>{ghost.seed}</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-400 font-bold">
              {formatRaceTime(ghost.timeMs)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-400">
              {replay.inputSource === 'recorded'
                ? 'Live Recorded Keys'
                : 'Estimated Keys'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            title="Change camera (C)"
            aria-label={`Camera: ${CAMERA_LABELS[cameraMode]} (C)`}
            className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-950/88 hover:bg-slate-800 border border-slate-700/80 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>{CAMERA_LABELS[cameraMode]} [C]</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRaceGhost();
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap shadow-lg"
          >
            <Ghost className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Race This Ghost</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onExit();
            }}
            data-testid="replay-exit-btn"
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-950/88 hover:bg-slate-800 border border-slate-700/80 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Exit [Esc]</span>
          </button>
        </div>
      </div>

      {/* Bottom Zone: Input Keys + Speed Telemetry + Media Scrubber */}
      <div className="flex flex-col gap-2">
        <div className="flex items-end justify-between gap-2 sm:gap-3">
          {/* Live Input Keys Display */}
          <div
            className="p-2 sm:p-3 rounded-xl bg-slate-950/88 border border-slate-700/80 shadow-xl flex flex-col gap-1 sm:gap-1.5 shrink-0"
            data-testid="replay-input-keys"
          >
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="text-[9px] sm:text-[10px] font-display font-bold uppercase tracking-wider text-slate-400">
                Driver Inputs
              </span>
              {replay.inputSource === 'inferred' && (
                <span className="text-[9px] sm:text-[10px] text-slate-500">Est.</span>
              )}
            </div>

            <div className="flex flex-col gap-1 sm:gap-1.5">
              {/* Top row: W aligned over S */}
              <div className="flex items-center gap-1 sm:gap-1.5">
                <div className="w-9 sm:w-12" aria-hidden="true" />
                <KeyCap
                  label="W"
                  subLabel="GAS"
                  active={replay.input.throttle}
                  tone="throttle"
                  testId="replay-key-w"
                />
                <div className="w-9 sm:w-12" aria-hidden="true" />
              </div>

              {/* Bottom row: A S D + SPACE */}
              <div className="flex items-center gap-1 sm:gap-1.5">
                <KeyCap
                  label="A"
                  subLabel="LEFT"
                  active={replay.input.left}
                  tone="steer"
                  testId="replay-key-a"
                />
                <KeyCap
                  label="S"
                  subLabel={replay.frenzyMode ? 'FRENZY' : 'REV'}
                  active={replay.input.reverse}
                  tone={replay.frenzyMode ? 'frenzy' : 'reverse'}
                  testId="replay-key-s"
                />
                <KeyCap
                  label="D"
                  subLabel="RIGHT"
                  active={replay.input.right}
                  tone="steer"
                  testId="replay-key-d"
                />
                <KeyCap
                  label="SPACE"
                  subLabel="DRIFT"
                  active={replay.input.handbrake}
                  tone="handbrake"
                  wide
                  testId="replay-key-space"
                />
              </div>
            </div>
          </div>

          {/* Right: Speedometer + Frenzy Status */}
          <div className="flex flex-col items-end gap-1.5 min-w-0">
            {replay.frenzyMode && (
              <div className="px-2 sm:px-2.5 py-1 rounded-md bg-cyan-500 text-slate-950 border border-cyan-300 text-[10px] sm:text-xs font-display font-bold tracking-wider shadow-lg whitespace-nowrap">
                <span className="sm:hidden">FRENZY · 2X REV</span>
                <span className="hidden sm:inline">FRENZY · 2X REVERSE</span>
              </div>
            )}
            <div className="px-2.5 sm:px-3.5 py-2 sm:py-2.5 rounded-xl bg-slate-950/88 border border-slate-700/80 shadow-xl flex flex-col items-end">
              <span
                className="font-mono-tabular text-2xl sm:text-3xl md:text-4xl font-bold text-slate-50 leading-none"
                data-testid="replay-speed"
              >
                {displaySpeed}
              </span>
              <span className="text-[10px] sm:text-[11px] font-semibold tracking-wider text-slate-400 mt-1 whitespace-nowrap">
                {unitLabel} ·{' '}
                <span
                  className={
                    replay.surface === 'ice'
                      ? 'text-sky-400'
                      : replay.surface === 'dirt'
                        ? 'text-amber-400'
                        : 'text-slate-200'
                  }
                >
                  {replay.surface.toUpperCase()}
                </span>
                {replay.drifting && !replay.frenzyMode ? ' · DRIFT' : ''}
              </span>
            </div>
          </div>
        </div>

        {/* Transport Controls & Timeline Scrubber */}
        <div
          className="pointer-events-auto w-full px-3 sm:px-4 py-2.5 rounded-xl bg-slate-950/92 border border-slate-700/80 shadow-2xl flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3"
          data-testid="replay-controls"
        >
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onTogglePlay();
              }}
              data-testid="replay-play-pause"
              aria-label={replay.playing ? 'Pause replay (Space)' : 'Play replay (Space)'}
              title={replay.playing ? 'Pause (Space)' : 'Play (Space)'}
              className="flex items-center justify-center w-9 h-9 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors"
            >
              {replay.playing ? (
                <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
              ) : (
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              data-testid="replay-restart"
              aria-label="Restart replay (R)"
              title="Restart replay (R)"
              className="flex items-center justify-center w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 transition-colors"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <span
            className="font-mono-tabular text-xs sm:text-sm font-bold text-slate-100 shrink-0"
            data-testid="replay-current-time"
          >
            {formatRaceTime(replay.currentTimeMs)}
          </span>

          <input
            type="range"
            aria-label="Replay timeline"
            data-testid="replay-scrubber"
            min={0}
            max={Math.max(1, replay.durationMs)}
            step={16}
            value={Math.min(replay.currentTimeMs, Math.max(1, replay.durationMs))}
            onChange={(e) => onSeek(Number(e.target.value))}
            className="flex-1 min-w-[100px] accent-cyan-400 cursor-pointer h-2 bg-slate-800 rounded-lg"
          />

          <span className="font-mono-tabular text-xs sm:text-sm text-slate-400 shrink-0">
            {formatRaceTime(replay.durationMs)}
          </span>

          <div
            className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800 shrink-0"
            role="group"
            aria-label="Playback speed"
          >
            {SPEED_OPTIONS.map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onChangeSpeed(spd);
                }}
                className={`px-2 py-1 rounded text-[11px] font-mono-tabular font-bold transition-colors ${
                  Math.abs(replay.speedMultiplier - spd) < 0.01
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
