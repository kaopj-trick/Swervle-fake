import { X } from 'lucide-react';
import type { CameraMode, GameSettings } from '../main/types';

interface SettingsModalProps {
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  onClose: () => void;
}

export function SettingsModal({
  settings,
  onChange,
  onClose,
}: SettingsModalProps) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-label="Game Settings"
    >
      <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-bold text-slate-50">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Default Camera */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="setting-camera"
            className="text-xs font-semibold text-slate-300"
          >
            Default Camera Perspective
          </label>
          <select
            id="setting-camera"
            value={settings.defaultCamera}
            onChange={(e) =>
              onChange({
                ...settings,
                defaultCamera: e.target.value as CameraMode,
              })
            }
            className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-sm"
          >
            <option value="chase">Third-Person Chase</option>
            <option value="close">Close Chase</option>
            <option value="first-person">First-Person Cockpit</option>
          </select>
        </div>

        {/* Speedometer Units */}
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-slate-200">
            Speed Readout
          </span>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800">
            <button
              type="button"
              onClick={() => onChange({ ...settings, speedUnit: 'u' })}
              className={`px-3 py-1 rounded text-xs font-semibold transition-colors ${
                settings.speedUnit === 'u'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Physics Units
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...settings, speedUnit: 'kmh' })}
              className={`px-3 py-1 rounded text-xs font-semibold transition-colors ${
                settings.speedUnit === 'kmh'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              KM/H
            </button>
          </div>
        </div>

        {/* Show Ghost */}
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-slate-200">
            Show Ghost Car
          </span>
          <button
            type="button"
            onClick={() =>
              onChange({ ...settings, showGhost: !settings.showGhost })
            }
            className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              settings.showGhost
                ? 'bg-cyan-500 text-slate-950'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            {settings.showGhost ? 'Enabled' : 'Hidden'}
          </button>
        </div>

        {/* Sound Effects */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-200">
              Engine &amp; Drift Audio
            </span>
            <button
              type="button"
              onClick={() =>
                onChange({ ...settings, soundEnabled: !settings.soundEnabled })
              }
              className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                settings.soundEnabled
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {settings.soundEnabled ? 'On' : 'Muted'}
            </button>
          </div>
          <label htmlFor="setting-volume" className="sr-only">
            Sound Volume
          </label>
          <input
            id="setting-volume"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.soundVolume}
            onChange={(e) =>
              onChange({ ...settings, soundVolume: Number(e.target.value) })
            }
            className="w-full accent-amber-500"
          />
        </div>

        {/* Touch Controls */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="setting-touch"
            className="text-xs font-semibold text-slate-300"
          >
            On-Screen Touch Controls
          </label>
          <select
            id="setting-touch"
            value={settings.touchControls}
            onChange={(e) =>
              onChange({
                ...settings,
                touchControls: e.target.value as GameSettings['touchControls'],
              })
            }
            className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-sm"
          >
            <option value="auto">Auto (Touch Devices)</option>
            <option value="on">Always Show</option>
            <option value="off">Off</option>
          </select>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-sm transition-colors"
        >
          Save &amp; Close
        </button>
      </div>
    </div>
  );
}
