import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  Home,
  LogIn,
  RotateCcw,
  Share2,
  Shuffle,
  Trophy,
} from 'lucide-react';
import type { EloUpdateResult } from '../main/elo';
import { formatFirebaseAuthError } from '../main/leaderboard';
import type { RaceFinishPayload } from '../main/SceneEngine';
import { formatRaceTime } from '../main/storage';

interface ResultsModalProps {
  seed: string;
  result: RaceFinishPayload;
  previousBestMs: number | null;
  signedInName: string | null;
  submissionStatus: 'idle' | 'submitting' | 'submitted' | 'error';
  submissionError: string | null;
  eloUpdate: EloUpdateResult | null;
  onRetry: () => void;
  onWatchReplay?: () => void;
  onGenerateAnother: () => void;
  onOpenLeaderboard: () => void;
  onSignInAndPost: () => Promise<void>;
  onMainMenu: () => void;
}

export function ResultsModal({
  seed,
  result,
  previousBestMs,
  signedInName,
  submissionStatus,
  submissionError,
  eloUpdate,
  onRetry,
  onWatchReplay,
  onGenerateAnother,
  onOpenLeaderboard,
  onSignInAndPost,
  onMainMenu,
}: ResultsModalProps) {
  const [copied, setCopied] = useState<'seed' | 'share' | 'ghost' | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);

  const isNewBest = previousBestMs === null || result.timeMs < previousBestMs;
  const deltaMs = previousBestMs !== null ? result.timeMs - previousBestMs : 0;

  const copyText = async (text: string, kind: 'seed' | 'share' | 'ghost') => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
    }
    setCopied(kind);
    window.setTimeout(() => setCopied(null), 1800);
  };

  const handleSignInAndPost = async () => {
    setSigningIn(true);
    setSignInError(null);
    try {
      await onSignInAndPost();
    } catch (err) {
      setSignInError(formatFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-label="Race Finished"
    >
      <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-6 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-3xl font-bold text-slate-50">
              Finish Line
            </h2>
            <p className="text-xs text-slate-400 font-mono-tabular mt-0.5">
              Seed: {seed}
            </p>
          </div>
          {isNewBest && (
            <span className="px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs font-display font-bold">
              NEW PERSONAL BEST
            </span>
          )}
        </div>

        {/* Stat Tiles */}
        <div className="grid grid-cols-2 gap-3">
          <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800">
            <div className="text-xs text-slate-400">Final Time</div>
            <div
              className="font-mono-tabular text-2xl font-bold text-amber-400 mt-1"
              data-testid="results-final-time"
            >
              {formatRaceTime(result.timeMs)}
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800">
            <div className="text-xs text-slate-400">Personal Best</div>
            <div className="font-mono-tabular text-lg font-bold text-slate-100 mt-1">
              {previousBestMs !== null
                ? formatRaceTime(Math.min(previousBestMs, result.timeMs))
                : formatRaceTime(result.timeMs)}
            </div>
            {previousBestMs !== null && (
              <div
                className={`text-xs font-mono-tabular mt-0.5 ${
                  deltaMs <= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {deltaMs <= 0
                  ? `-${(Math.abs(deltaMs) / 1000).toFixed(3)}s`
                  : `+${(deltaMs / 1000).toFixed(3)}s`}
              </div>
            )}
          </div>

          <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
            <div className="text-xs text-slate-400">Top Speed</div>
            <div className="font-mono-tabular text-lg font-bold text-slate-100 mt-0.5">
              {Math.round(result.maxSpeed)}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
            <div className="text-xs text-slate-400">Max Reverse</div>
            <div className="font-mono-tabular text-lg font-bold text-cyan-400 mt-0.5">
              {Math.round(result.maxBackwardSpeed)}
              {result.usedFrenzy ? ' · Frenzy' : ''}
            </div>
          </div>
        </div>

        {/* Leaderboard Sync Banner */}
        <div className="flex flex-col gap-1.5">
          <div className="px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
            {signedInName ? (
              <div className="text-xs text-slate-300 min-w-0">
                {submissionStatus === 'submitting' && (
                  <span>Posting time &amp; updating Elo as {signedInName}...</span>
                )}
                {submissionStatus === 'submitted' && (
                  <div className="flex flex-col gap-0.5">
                    <span className="text-emerald-400 font-semibold">
                      Time &amp; ghost posted as {signedInName}
                    </span>
                    {eloUpdate && (
                      <span className="font-mono-tabular text-[11px] text-cyan-300">
                        Elo {eloUpdate.nextElo} (
                        {eloUpdate.delta >= 0
                          ? `+${eloUpdate.delta}`
                          : eloUpdate.delta}
                        ) · Track Rank #{eloUpdate.rank} of{' '}
                        {eloUpdate.totalPlayers}
                      </span>
                    )}
                  </div>
                )}
                {submissionStatus === 'error' && (
                  <span className="text-rose-400">
                    {submissionError || 'Failed to post time.'}
                  </span>
                )}
                {submissionStatus === 'idle' && (
                  <span>Ready to view on global leaderboard</span>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={handleSignInAndPost}
                disabled={signingIn}
                className="flex items-center gap-1.5 text-xs font-semibold text-amber-400 hover:text-amber-300 transition-colors text-left"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {signingIn ? 'Signing in...' : 'Sign in with Google to post time'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Leaderboard</span>
            </button>
          </div>
          {signInError && (
            <p className="text-xs text-rose-400 px-1">{signInError}</p>
          )}
        </div>

        {/* Primary Actions */}
        <div className="flex flex-col gap-2.5">
          <div className={onWatchReplay ? 'grid grid-cols-2 gap-2' : ''}>
            <button
              type="button"
              data-start="true"
              onClick={onRetry}
              className="flex items-center justify-center gap-2 w-full py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-base transition-colors"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Retry Track</span>
            </button>

            {onWatchReplay && (
              <button
                type="button"
                data-testid="results-watch-replay"
                onClick={onWatchReplay}
                className="flex items-center justify-center gap-2 w-full py-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-display font-bold text-sm transition-colors"
              >
                <Eye className="w-4 h-4 text-sky-400" aria-hidden="true" />
                <span>Watch Replay</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onGenerateAnother}
            className="flex items-center justify-center gap-2 w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-sm transition-colors"
          >
            <Shuffle className="w-4 h-4" aria-hidden="true" />
            <span>Generate Another Map</span>
          </button>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => copyText(seed, 'seed')}
              className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {copied === 'seed' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copied === 'seed' ? 'Copied' : 'Copy Seed'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                copyText(
                  `${window.location.origin}${window.location.pathname}?seed=${encodeURIComponent(seed)}`,
                  'share'
                )
              }
              className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {copied === 'share' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copied === 'share' ? 'Link Copied' : 'Share Seed'}</span>
            </button>

            <button
              type="button"
              onClick={() => copyText(JSON.stringify(result.ghost), 'ghost')}
              className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {copied === 'ghost' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copied === 'ghost' ? 'Copied' : 'Copy Ghost'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onMainMenu}
            className="flex items-center justify-center gap-2 w-full py-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 text-sm font-semibold transition-colors"
          >
            <Home className="w-4 h-4" aria-hidden="true" />
            <span>Main Menu</span>
          </button>
        </div>
      </div>
    </div>
  );
}
