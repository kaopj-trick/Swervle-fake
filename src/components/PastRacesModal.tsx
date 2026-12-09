import { useState } from 'react';
import { Eye, Play, Trash2, Upload, X } from 'lucide-react';
import type { GhostRecording, RaceRecord } from '../main/types';
import { formatRaceTime, validateGhostJson } from '../main/storage';

interface PastRacesModalProps {
  records: RaceRecord[];
  onPlaySeed: (seed: string) => void;
  onWatchGhost?: (record: RaceRecord) => void;
  onImportGhost: (ghost: GhostRecording) => void;
  onDeleteRecord?: (recordId: string) => void;
  onClearHistory: () => void;
  onClose: () => void;
}

export function PastRacesModal({
  records,
  onPlaySeed,
  onWatchGhost,
  onImportGhost,
  onDeleteRecord,
  onClearHistory,
  onClose,
}: PastRacesModalProps) {
  const [ghostJson, setGhostJson] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);

  const handleImport = () => {
    const parsed = validateGhostJson(ghostJson);
    if (!parsed) {
      setImportStatus('Invalid ghost JSON. Paste a valid exported ghost.');
      return;
    }
    onImportGhost(parsed);
    setGhostJson('');
    setImportStatus(
      `Loaded ghost for seed ${parsed.seed} (${formatRaceTime(parsed.timeMs)}).`
    );
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-label="Past Races and Ghosts"
    >
      <div className="w-full max-w-2xl rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-6 flex flex-col gap-4 max-h-[88vh]">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-50">
              Past Races &amp; Ghosts
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Personal best times, past seeds, and imported rival ghosts.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close past races"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Race History List */}
        <div className="flex-1 overflow-y-auto rounded-lg bg-slate-950 border border-slate-800 p-3 flex flex-col gap-2 min-h-[160px]">
          {records.length === 0 ? (
            <div className="text-sm text-slate-400 text-center py-8">
              No completed runs yet. Finish a race to record your time and ghost!
            </div>
          ) : (
            records.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-800"
              >
                <div className="flex flex-col">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tabular text-base font-bold text-amber-400">
                      {formatRaceTime(r.timeMs)}
                    </span>
                    <span className="font-mono-tabular text-xs text-slate-200">
                      {r.seed}
                    </span>
                    {r.usedFrenzy && (
                      <span className="text-[11px] font-semibold text-cyan-400">
                        · Frenzy
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-400 capitalize">
                    {r.mode} · {r.biome} · Top {Math.round(r.maxSpeed)} · Rev{' '}
                    {Math.round(r.maxBackwardSpeed)}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {onWatchGhost &&
                    r.ghost &&
                    r.ghost.frames.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onWatchGhost(r)}
                        aria-label={`Watch Ghost ${r.seed} ${formatRaceTime(r.timeMs)}`}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                        <span>Watch</span>
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => onPlaySeed(r.seed)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span>Race Seed</span>
                  </button>
                  {onDeleteRecord && (
                    <button
                      type="button"
                      onClick={() => onDeleteRecord(r.id)}
                      aria-label={`Delete run ${r.seed} ${formatRaceTime(r.timeMs)}`}
                      title="Delete run"
                      className="p-1.5 rounded-md border border-slate-700 text-slate-400 hover:text-rose-300 hover:border-rose-500/60 hover:bg-rose-500/10 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Import Rival Ghost */}
        <div className="flex flex-col gap-2 pt-2 border-t border-slate-800">
          <label
            htmlFor="ghost-import-input"
            className="text-xs font-semibold text-slate-300"
          >
            Import Another Player&apos;s Ghost (JSON)
          </label>
          <div className="flex gap-2">
            <input
              id="ghost-import-input"
              type="text"
              value={ghostJson}
              onChange={(e) => setGhostJson(e.target.value)}
              placeholder='Paste exported ghost JSON here...'
              className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-xs font-mono-tabular focus:outline-none focus:border-cyan-400"
            />
            <button
              type="button"
              onClick={handleImport}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Import &amp; Race</span>
            </button>
          </div>
          {importStatus && (
            <p className="text-xs text-cyan-300">{importStatus}</p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2">
          {records.length > 0 ? (
            <button
              type="button"
              onClick={onClearHistory}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-rose-400 hover:bg-slate-800 text-xs font-semibold transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear History</span>
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-semibold transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
