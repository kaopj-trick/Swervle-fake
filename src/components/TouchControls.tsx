import { useRef } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import type { ControlInput } from '../game/types';

interface TouchControlsProps {
  onInputChange: (partial: Partial<ControlInput>) => void;
}

type ControlKey = keyof ControlInput;

/**
 * Multi-touch controls supporting simultaneous steering + throttle/reverse/handbrake.
 */
export function TouchControls({ onInputChange }: TouchControlsProps) {
  const activePointers = useRef<Map<number, ControlKey>>(new Map());

  const recompute = () => {
    const values = new Set(activePointers.current.values());
    onInputChange({
      left: values.has('left'),
      right: values.has('right'),
      throttle: values.has('throttle'),
      reverse: values.has('reverse'),
      handbrake: values.has('handbrake'),
    });
  };

  const bindTouch = (key: ControlKey) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      activePointers.current.set(e.pointerId, key);
      recompute();
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      activePointers.current.delete(e.pointerId);
      recompute();
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      activePointers.current.delete(e.pointerId);
      recompute();
    },
  });

  return (
    <div
      className="fixed inset-x-0 bottom-20 z-20 px-4 flex items-end justify-between pointer-events-none select-none"
      data-testid="touch-controls"
    >
      {/* Left Cluster: Steering */}
      <div className="flex items-center gap-3 pointer-events-auto">
        <button
          type="button"
          aria-label="Steer Left"
          {...bindTouch('left')}
          className="w-16 h-16 rounded-xl bg-slate-950/82 active:bg-amber-500 active:text-slate-950 border border-slate-600/80 text-slate-100 flex items-center justify-center shadow-lg touch-none"
        >
          <ArrowLeft className="w-7 h-7" />
        </button>
        <button
          type="button"
          aria-label="Steer Right"
          {...bindTouch('right')}
          className="w-16 h-16 rounded-xl bg-slate-950/82 active:bg-amber-500 active:text-slate-950 border border-slate-600/80 text-slate-100 flex items-center justify-center shadow-lg touch-none"
        >
          <ArrowRight className="w-7 h-7" />
        </button>
      </div>

      {/* Right Cluster: Handbrake, Reverse, Gas */}
      <div className="flex items-end gap-2.5 pointer-events-auto">
        <button
          type="button"
          aria-label="Handbrake"
          {...bindTouch('handbrake')}
          className="px-3.5 h-14 rounded-xl bg-slate-950/82 active:bg-rose-500 border border-slate-600/80 text-slate-100 text-xs font-display font-bold tracking-wider shadow-lg touch-none"
        >
          DRIFT
        </button>
        <button
          type="button"
          aria-label="Reverse or Frenzy"
          {...bindTouch('reverse')}
          className="w-14 h-14 rounded-xl bg-slate-950/82 active:bg-cyan-500 active:text-slate-950 border border-slate-600/80 text-slate-100 flex items-center justify-center shadow-lg touch-none"
        >
          <ArrowDown className="w-6 h-6" />
        </button>
        <button
          type="button"
          aria-label="Accelerate"
          {...bindTouch('throttle')}
          className="w-16 h-20 rounded-xl bg-amber-500/90 active:bg-amber-400 border border-amber-300 text-slate-950 flex items-center justify-center shadow-lg touch-none"
        >
          <ArrowUp className="w-7 h-7" />
        </button>
      </div>
    </div>
  );
}
