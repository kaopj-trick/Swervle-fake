import { Camera, Eye, EyeOff, Home, Play, RotateCcw, Undo2 } from 'lucide-react';
import type { CameraMode } from '../main/types';

interface PauseModalProps {
  seed: string;
  cameraMode: CameraMode;
  showGhost: boolean;
  onResume: () => void;
  onRestart: () => void;
  onRecover: () => void;
  onCycleCamera: () => void;
  onToggleGhost: () => void;
  onMainMenu: () => void;
}

export function PauseModal({
  seed,
  cameraMode,
  showGhost,
  onResume,
  onRestart,
  onRecover,
  onCycleCamera,
  onToggleGhost,
  onMainMenu,
}: PauseModalProps) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-label="Race Paused"
    >
      <div className="w-full max-w-sm rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-6 flex flex-col gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-50">
            Race Paused
          </h2>
          <p className="text-xs text-slate-400 font-mono-tabular mt-0.5">
            Seed: {seed}
          </p>
        </div>

        <button
          type="button"
          onClick={onResume}
          className="flex items-center justify-between px-4 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-base transition-colors"
        >
          <span>Resume Race</span>
          <Play className="w-4 h-4 fill-current" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onRecover}
          className="flex items-center justify-between px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-semibold transition-colors"
        >
          <span>Recover Checkpoint [R]</span>
          <Undo2 className="w-4 h-4 text-amber-400" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onRestart}
          className="flex items-center justify-between px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-semibold transition-colors"
        >
          <span>Restart Race [F]</span>
          <RotateCcw className="w-4 h-4 text-rose-400" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onCycleCamera}
          className="flex items-center justify-between px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-semibold transition-colors"
        >
          <span>Camera: {cameraMode} [C]</span>
          <Camera className="w-4 h-4 text-sky-400" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onToggleGhost}
          className="flex items-center justify-between px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-semibold transition-colors"
        >
          <span>Ghost: {showGhost ? 'Visible' : 'Hidden'} [G]</span>
          {showGhost ? (
            <Eye className="w-4 h-4 text-cyan-400" aria-hidden="true" />
          ) : (
            <EyeOff className="w-4 h-4 text-slate-400" aria-hidden="true" />
          )}
        </button>

        <div className="h-px bg-slate-800 my-1" />

        <button
          type="button"
          onClick={onMainMenu}
          className="flex items-center justify-between px-4 py-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 text-sm font-semibold transition-colors"
        >
          <span>Main Menu</span>
          <Home className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
