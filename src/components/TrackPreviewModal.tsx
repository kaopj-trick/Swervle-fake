import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Play, Share2, Shuffle, Trophy, X } from 'lucide-react';
import type { MapMode, TrackData } from '../main/types';
import { formatRaceTime } from '../main/storage';

interface TrackPreviewModalProps {
  mode: MapMode;
  track: TrackData;
  personalBestMs: number | null;
  onGenerateRandom: () => void;
  onApplySeed: (seed: string) => void;
  onSwitchDaily: () => void;
  onOpenLeaderboard: () => void;
  onStartRace: () => void;
  onClose: () => void;
}

export function TrackPreviewModal({
  mode,
  track,
  personalBestMs,
  onGenerateRandom,
  onApplySeed,
  onSwitchDaily,
  onOpenLeaderboard,
  onStartRace,
  onClose,
}: TrackPreviewModalProps) {
  const [seedInput, setSeedInput] = useState(track.seed);
  const [copiedType, setCopiedType] = useState<'seed' | 'link' | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setSeedInput(track.seed);
  }, [track.seed]);

  // Draw deterministic top-down track preview + elevation silhouette
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    for (let x = 32; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 32; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const { minX, maxX, minZ, maxZ } = track.bounds;
    const spanX = Math.max(40, maxX - minX);
    const spanZ = Math.max(40, maxZ - minZ);
    const pad = 28;
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2 - 36) / spanZ);
    const offsetX = (w - spanX * scale) * 0.5 - minX * scale;
    const offsetZ = (h - 36 - spanZ * scale) * 0.5 - minZ * scale;

    const toPx = (x: number, z: number): [number, number] => [
      x * scale + offsetX,
      z * scale + offsetZ,
    ];

    // Draw road segments colored by surface
    const samples = track.samples;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7;

    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      const [ax, ay] = toPx(a.x, a.z);
      const [bx, by] = toPx(b.x, b.z);
      ctx.strokeStyle = a.isRamp
        ? '#f59e0b'
        : a.surface === 'ice'
          ? '#38bdf8'
          : a.surface === 'dirt'
            ? '#ca8a04'
            : '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }

    // Checkpoints
    track.checkpoints.forEach((cp, idx) => {
      const [cx, cy] = toPx(cp.x, cp.z);
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 7px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), cx, cy + 0.5);
    });

    // Start & Finish markers
    const [sx, sy] = toPx(track.startGate.x, track.startGate.z);
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.arc(sx, sy, 6, 0, Math.PI * 2);
    ctx.fill();

    const [fx, fy] = toPx(track.finishGate.x, track.finishGate.z);
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(fx, fy, 6, 0, Math.PI * 2);
    ctx.fill();

    // Bottom elevation profile strip
    const stripTop = h - 30;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
    ctx.fillRect(0, stripTop, w, 30);
    const minY = track.bounds.minY;
    const spanY = Math.max(4, track.bounds.maxY - minY);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    samples.forEach((s, i) => {
      const px = (i / (samples.length - 1)) * (w - 20) + 10;
      const py = h - 5 - ((s.y - minY) / spanY) * 20;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }, [track]);

  const handleCopy = async (kind: 'seed' | 'link') => {
    const text =
      kind === 'seed'
        ? track.seed
        : `${window.location.origin}${window.location.pathname}?seed=${encodeURIComponent(track.seed)}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback copy
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
    }
    setCopiedType(kind);
    window.setTimeout(() => setCopiedType(null), 1800);
  };

  const title =
    mode === 'daily'
      ? 'Daily Map'
      : mode === 'random'
        ? 'Random Map'
        : 'Custom Seed Map';

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-2xl rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-5 md:p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-50">
              {title}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Biome: <span className="capitalize text-slate-200">{track.biome}</span>
              {' · '}
              Length: <span className="font-mono-tabular text-slate-200">{Math.round(track.totalLength)}m</span>
              {' · '}
              Ramps: <span className="font-mono-tabular text-slate-200">{track.validation.rampCount}</span>
              {personalBestMs !== null && (
                <>
                  {' · '}
                  Best: <span className="font-mono-tabular text-amber-400">{formatRaceTime(personalBestMs)}</span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close map preview"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Seed Controls */}
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'seeded' ? (
              <form
                className="flex-1 flex items-center gap-2 min-w-[220px]"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (seedInput.trim()) onApplySeed(seedInput.trim());
                }}
              >
                <label htmlFor="seed-input" className="sr-only">
                  Custom Track Seed
                </label>
                <input
                  id="seed-input"
                  type="text"
                  value={seedInput}
                  onChange={(e) => setSeedInput(e.target.value)}
                  placeholder="Enter seed or paste friend's seed..."
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 font-mono-tabular text-sm focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap"
                >
                  Load Seed
                </button>
              </form>
            ) : (
              <div className="flex-1 flex items-center gap-2 min-w-[180px] px-3 py-2 rounded-lg bg-slate-950 border border-slate-800">
                <span className="text-xs text-slate-400">Seed</span>
                <span className="font-mono-tabular text-sm font-bold text-slate-100 truncate">
                  {track.seed}
                </span>
              </div>
            )}

            {mode === 'random' && (
              <button
                type="button"
                onClick={onGenerateRandom}
                className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-sm transition-colors whitespace-nowrap"
              >
                <Shuffle className="w-4 h-4" aria-hidden="true" />
                <span>Generate Random Map</span>
              </button>
            )}

            {mode === 'daily' && (
              <button
                type="button"
                onClick={onSwitchDaily}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                Today&apos;s Daily
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopy('seed')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {copiedType === 'seed' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copiedType === 'seed' ? 'Copied' : 'Copy Seed'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleCopy('link')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {copiedType === 'link' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copiedType === 'link' ? 'Link Copied' : 'Share Seed'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Leaderboard</span>
            </button>
          </div>
        </div>

        {/* 2D Map Preview Canvas */}
        <div className="rounded-lg overflow-hidden border border-slate-800 bg-slate-950">
          <canvas
            ref={canvasRef}
            width={620}
            height={280}
            className="w-full h-auto block"
            aria-label="Top-down track preview"
          />
        </div>

        {/* Surface Legend + Validation & Start */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-slate-400 inline-block" />
              Asphalt
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-yellow-600 inline-block" />
              Dirt
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-400 inline-block" />
              Ice
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" />
              Ramps
            </span>
            <span className="text-emerald-400 font-medium">
              {track.validation.valid ? 'Verified Traversable' : 'Validated'}
            </span>
          </div>

          <button
            type="button"
            data-start="true"
            onClick={onStartRace}
            className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-base transition-colors whitespace-nowrap"
          >
            <span>Start Race</span>
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
