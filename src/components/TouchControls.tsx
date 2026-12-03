import { useEffect, useRef } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import type { ControlInput } from '../main/types';

interface TouchControlsProps {
  onInputChange: (partial: Partial<ControlInput>) => void;
}

type ControlKey = keyof ControlInput;

/**
 * Multi-touch controls supporting simultaneous steering + throttle/reverse/handbrake.
 * Explicitly blocks iOS/iPadOS double-tap-to-zoom and gesture zoom during rapid taps.
 */
export function TouchControls({ onInputChange }: TouchControlsProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const activePointers = useRef<Map<number, ControlKey>>(new Map());

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const preventZoom = (e: Event) => {
      e.preventDefault();
    };

    el.addEventListener('touchstart', preventZoom, { passive: false });
    el.addEventListener('touchend', preventZoom, { passive: false });
    el.addEventListener('touchmove', preventZoom, { passive: false });
    el.addEventListener('gesturestart', preventZoom, { passive: false });
    el.addEventListener('gesturechange', preventZoom, { passive: false });
    el.addEventListener('gestureend', preventZoom, { passive: false });
    el.addEventListener('dblclick', preventZoom, { passive: false });

    return () => {
      el.removeEventListener('touchstart', preventZoom);
      el.removeEventListener('touchend', preventZoom);
      el.removeEventListener('touchmove', preventZoom);
      el.removeEventListener('gesturestart', preventZoom);
      el.removeEventListener('gesturechange', preventZoom);
      el.removeEventListener('gestureend', preventZoom);
      el.removeEventListener('dblclick', preventZoom);
    };
  }, []);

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
    onDoubleClick: (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
    },
    onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
    },
  });

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-20 pointer-events-none select-none touch-none"
      data-testid="touch-controls"
    >
      {/* Bottom-Left Cluster: Large Steering Controls */}
      <div className="fixed left-3 bottom-4 sm:left-5 sm:bottom-6 flex items-center gap-2 sm:gap-3 pointer-events-auto touch-none select-none">
        <button
          type="button"
          aria-label="Steer Left"
          {...bindTouch('left')}
          className="w-[88px] h-[92px] sm:w-28 sm:h-28 rounded-2xl bg-slate-950/84 active:bg-amber-500 active:text-slate-950 active:scale-95 border-2 border-slate-600/85 text-slate-100 flex flex-col items-center justify-center gap-0.5 shadow-xl touch-none select-none transition-transform"
        >
          <ArrowLeft className="w-10 h-10 sm:w-12 sm:h-12" />
          <span className="text-[10px] sm:text-xs font-display font-bold tracking-wider opacity-75">
            LEFT
          </span>
        </button>
        <button
          type="button"
          aria-label="Steer Right"
          {...bindTouch('right')}
          className="w-[88px] h-[92px] sm:w-28 sm:h-28 rounded-2xl bg-slate-950/84 active:bg-amber-500 active:text-slate-950 active:scale-95 border-2 border-slate-600/85 text-slate-100 flex flex-col items-center justify-center gap-0.5 shadow-xl touch-none select-none transition-transform"
        >
          <ArrowRight className="w-10 h-10 sm:w-12 sm:h-12" />
          <span className="text-[10px] sm:text-xs font-display font-bold tracking-wider opacity-75">
            RIGHT
          </span>
        </button>
      </div>

      {/* Bottom-Right Cluster: Handbrake, Reverse, Gas (positioned cleanly above speedometer) */}
      <div className="fixed right-3 bottom-36 sm:right-5 sm:bottom-40 flex items-end gap-2 sm:gap-2.5 pointer-events-auto touch-none select-none">
        <button
          type="button"
          aria-label="Handbrake"
          {...bindTouch('handbrake')}
          className="px-3.5 h-14 rounded-xl bg-slate-950/84 active:bg-rose-500 border border-slate-600/80 text-slate-100 text-xs font-display font-bold tracking-wider shadow-lg touch-none select-none"
        >
          DRIFT
        </button>
        <button
          type="button"
          aria-label="Reverse or Frenzy"
          {...bindTouch('reverse')}
          className="w-14 h-14 rounded-xl bg-slate-950/84 active:bg-cyan-500 active:text-slate-950 border border-slate-600/80 text-slate-100 flex items-center justify-center shadow-lg touch-none select-none"
        >
          <ArrowDown className="w-6 h-6" />
        </button>
        <button
          type="button"
          aria-label="Accelerate"
          {...bindTouch('throttle')}
          className="w-16 h-20 rounded-xl bg-amber-500/90 active:bg-amber-400 border border-amber-300 text-slate-950 flex items-center justify-center shadow-lg touch-none select-none"
        >
          <ArrowUp className="w-7 h-7" />
        </button>
      </div>
    </div>
  );
}
