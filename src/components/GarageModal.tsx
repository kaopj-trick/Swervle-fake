import { X } from 'lucide-react';
import type { GarageConfig, SpoilerStyle } from '../game/types';

interface GarageModalProps {
  config: GarageConfig;
  onChange: (next: GarageConfig) => void;
  onClose: () => void;
}

const BODY_COLORS = [
  { name: 'Crimson', hex: '#EF4444' },
  { name: 'Amber', hex: '#F59E0B' },
  { name: 'Cyan', hex: '#06B6D4' },
  { name: 'Emerald', hex: '#10B981' },
  { name: 'Cobalt', hex: '#3B82F6' },
  { name: 'Slate', hex: '#334155' },
  { name: 'Pearl', hex: '#F8FAFC' },
];

const ACCENT_COLORS = [
  { name: 'White', hex: '#F8FAFC' },
  { name: 'Obsidian', hex: '#0F172A' },
  { name: 'Gold', hex: '#FBBF24' },
  { name: 'Electric Cyan', hex: '#22D3EE' },
  { name: 'Crimson', hex: '#EF4444' },
];

const RIM_COLORS = [
  { name: 'Alloy Silver', hex: '#CBD5E1' },
  { name: 'Bronze', hex: '#D97706' },
  { name: 'Graphite', hex: '#334155' },
  { name: 'White', hex: '#F8FAFC' },
];

const SPOILER_STYLES: Array<{ id: SpoilerStyle; label: string }> = [
  { id: 'gt', label: 'GT Wing' },
  { id: 'rally', label: 'Rally Box' },
  { id: 'ducktail', label: 'Ducktail' },
  { id: 'none', label: 'Clean' },
];

export function GarageModal({ config, onChange, onClose }: GarageModalProps) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-label="Vehicle Garage"
    >
      <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-50">
              Garage
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Paint, stripes, rims, and aero update live on your car.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close garage"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Paint */}
        <div>
          <div className="text-xs font-semibold text-slate-300 mb-2">
            Body Paint
          </div>
          <div className="flex flex-wrap gap-2">
            {BODY_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                aria-label={`Body color ${c.name}`}
                onClick={() => onChange({ ...config, bodyColor: c.hex })}
                className={`w-9 h-9 rounded-lg border-2 transition-transform ${
                  config.bodyColor === c.hex
                    ? 'border-white scale-110'
                    : 'border-slate-700 hover:scale-105'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
        </div>

        {/* Accent Stripe */}
        <div>
          <div className="text-xs font-semibold text-slate-300 mb-2">
            Racing Trim &amp; Stripe
          </div>
          <div className="flex flex-wrap gap-2">
            {ACCENT_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                aria-label={`Accent color ${c.name}`}
                onClick={() => onChange({ ...config, accentColor: c.hex })}
                className={`w-9 h-9 rounded-lg border-2 transition-transform ${
                  config.accentColor === c.hex
                    ? 'border-amber-400 scale-110'
                    : 'border-slate-700 hover:scale-105'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
        </div>

        {/* Rim Finish */}
        <div>
          <div className="text-xs font-semibold text-slate-300 mb-2">
            Wheel Finish
          </div>
          <div className="flex flex-wrap gap-2">
            {RIM_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                aria-label={`Rim color ${c.name}`}
                onClick={() => onChange({ ...config, rimColor: c.hex })}
                className={`w-9 h-9 rounded-lg border-2 transition-transform ${
                  config.rimColor === c.hex
                    ? 'border-amber-400 scale-110'
                    : 'border-slate-700 hover:scale-105'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
        </div>

        {/* Rear Spoiler */}
        <div>
          <div className="text-xs font-semibold text-slate-300 mb-2">
            Rear Aero
          </div>
          <div className="grid grid-cols-2 gap-2">
            {SPOILER_STYLES.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onChange({ ...config, spoiler: s.id })}
                className={`px-3 py-2 rounded-lg text-sm font-semibold border transition-colors ${
                  config.spoiler === s.id
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-slate-950 text-slate-200 border-slate-800 hover:bg-slate-800'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-sm transition-colors"
        >
          Done
        </button>
      </div>
    </div>
  );
}
