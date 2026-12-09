import { useMemo, useState } from 'react';
import {
  Award,
  Eye,
  Ghost,
  LogIn,
  Play,
  RefreshCw,
  Shield,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  ELO_CONSTANTS,
  buildEloLeaderboard,
  type PlayerStatsRecord,
} from '../main/elo';
import {
  filterAndSortLeaderboard,
  formatFirebaseAuthError,
  groupLeaderboardByPlayer,
  type LeaderboardEntry,
} from '../main/leaderboard';
import { formatRaceTime } from '../main/storage';

interface LeaderboardModalProps {
  currentSeed: string;
  entries: LeaderboardEntry[];
  playerStats: PlayerStatsRecord[];
  loading: boolean;
  error: string | null;
  user: User | null;
  isAdmin?: boolean;
  pinnedGhostRunId?: string | null;
  onRefresh: () => void;
  onSignIn: () => Promise<void>;
  onPlaySeed: (seed: string) => void;
  onRaceGhost: (entry: LeaderboardEntry) => void;
  onWatchGhost?: (entry: LeaderboardEntry) => void;
  watchingRunId?: string | null;
  onRaceTrackGhosts?: () => void;
  onAdminDeleteRun?: (runId: string) => Promise<void>;
  onOpenAdmin?: () => void;
  onClose: () => void;
}

type ScopeMode = 'track' | 'all';
type ViewMode = 'all-runs' | 'by-player' | 'elo';

function formatRunDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function LeaderboardModal({
  currentSeed,
  entries,
  playerStats,
  loading,
  error,
  user,
  isAdmin = false,
  pinnedGhostRunId = null,
  onRefresh,
  onSignIn,
  onPlaySeed,
  onRaceGhost,
  onWatchGhost,
  watchingRunId = null,
  onRaceTrackGhosts,
  onAdminDeleteRun,
  onOpenAdmin,
  onClose,
}: LeaderboardModalProps) {
  const [scope, setScope] = useState<ScopeMode>('track');
  const [viewMode, setViewMode] = useState<ViewMode>('all-runs');
  const [selectedPlayerUid, setSelectedPlayerUid] = useState<string>('');
  const [signingIn, setSigningIn] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [confirmDeleteRunId, setConfirmDeleteRunId] = useState<string | null>(
    null
  );
  const [deletingRunId, setDeletingRunId] = useState<string | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(50);

  const seedFilter = scope === 'track' ? currentSeed : null;

  // Distinct players present in the current scope for the player filter dropdown
  const availablePlayers = useMemo(() => {
    const map = new Map<string, string>();
    const scoped = filterAndSortLeaderboard(entries, { seedFilter });
    for (const e of scoped) {
      if (!map.has(e.playerUid)) {
        map.set(e.playerUid, e.playerName);
      }
    }
    return Array.from(map.entries()).map(([uid, name]) => ({ uid, name }));
  }, [entries, seedFilter]);

  const rankedRuns = useMemo(
    () =>
      filterAndSortLeaderboard(entries, {
        seedFilter,
        playerUidFilter: selectedPlayerUid || null,
      }),
    [entries, seedFilter, selectedPlayerUid]
  );

  const groupedPlayers = useMemo(
    () => groupLeaderboardByPlayer(entries, seedFilter),
    [entries, seedFilter]
  );

  const statsMap = useMemo(() => {
    const map = new Map<string, PlayerStatsRecord>();
    for (const s of playerStats) {
      map.set(s.uid, s);
    }
    return map;
  }, [playerStats]);

  const eloRows = useMemo(
    () => buildEloLeaderboard(playerStats, entries, { includeBanned: isAdmin }),
    [playerStats, entries, isAdmin]
  );

  const trackGhostPlayerCount = useMemo(() => {
    const uids = new Set<string>();
    for (const e of entries) {
      if (e.seed === currentSeed && e.hasGhost === true) {
        if (!user || e.playerUid !== user.uid) {
          uids.add(e.playerUid);
        }
      }
    }
    return uids.size;
  }, [entries, currentSeed, user]);

  const anyTrackGhosts = useMemo(
    () => entries.some((e) => e.seed === currentSeed && e.hasGhost === true),
    [entries, currentSeed]
  );

  const hasGhostlessRunsInScope = useMemo(
    () => viewMode !== 'elo' && rankedRuns.some((r) => !r.hasGhost),
    [rankedRuns, viewMode]
  );

  const handleSignIn = async () => {
    setSigningIn(true);
    setSignInError(null);
    try {
      await onSignIn();
    } catch (err) {
      setSignInError(formatFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleAdminDelete = async (runId: string) => {
    if (!onAdminDeleteRun) return;
    setDeletingRunId(runId);
    setAdminError(null);
    try {
      await onAdminDeleteRun(runId);
      setConfirmDeleteRunId(null);
    } catch (err) {
      setAdminError(
        err instanceof Error ? err.message : 'Could not delete run.'
      );
    } finally {
      setDeletingRunId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-label="Global Leaderboard"
    >
      <div className="w-full max-w-3xl rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-5 sm:p-6 flex flex-col gap-4 max-h-[90vh]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
              <Trophy className="w-5 h-5 text-amber-400" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-50 leading-none">
                Leaderboard
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Every recorded time of each player. Race any saved ghost directly.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {isAdmin && onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-xs font-bold transition-colors whitespace-nowrap"
              >
                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Admin</span>
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh leaderboard"
              title="Refresh leaderboard"
              className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close leaderboard"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Account Callout when Signed Out */}
        {!user && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-800">
            <span className="text-xs text-slate-300">
              Sign in with Google to submit your times and appear on the leaderboard.
            </span>
            <button
              type="button"
              onClick={handleSignIn}
              disabled={signingIn}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{signingIn ? 'Signing in...' : 'Sign In'}</span>
            </button>
          </div>
        )}

        {/* Filter & View Mode Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {viewMode !== 'elo' ? (
            <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setScope('track');
                  setSelectedPlayerUid('');
                  setVisibleLimit(50);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  scope === 'track'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                This Track ({currentSeed})
              </button>
              <button
                type="button"
                onClick={() => {
                  setScope('all');
                  setSelectedPlayerUid('');
                  setVisibleLimit(50);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  scope === 'all'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                All Tracks
              </button>
            </div>
          ) : (
            <div className="text-xs font-semibold text-cyan-300 px-1">
              Global Competitive Elo Standings
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {viewMode !== 'elo' && onRaceTrackGhosts && anyTrackGhosts && (
              <button
                type="button"
                onClick={onRaceTrackGhosts}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap"
              >
                <Ghost className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {trackGhostPlayerCount > 0
                    ? `Race ${trackGhostPlayerCount} ${trackGhostPlayerCount === 1 ? 'Opponent Ghost' : 'Opponent Ghosts'}`
                    : 'Race Saved Ghost'}
                </span>
              </button>
            )}

            {viewMode === 'all-runs' && availablePlayers.length > 0 && (
              <select
                aria-label="Filter by player"
                value={selectedPlayerUid}
                onChange={(e) => {
                  setSelectedPlayerUid(e.target.value);
                  setVisibleLimit(50);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 text-xs font-semibold focus:outline-none focus:border-cyan-400"
              >
                <option value="">All Players ({availablePlayers.length})</option>
                {availablePlayers.map((p) => (
                  <option key={p.uid} value={p.uid}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setViewMode('all-runs');
                  setVisibleLimit(50);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  viewMode === 'all-runs'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Every Time
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('by-player');
                  setVisibleLimit(50);
                }}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  viewMode === 'by-player'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                <span>By Player</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('elo');
                  setVisibleLimit(50);
                }}
                data-testid="leaderboard-elo-tab"
                className={`flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  viewMode === 'elo'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Award className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Elo Rankings</span>
              </button>
            </div>
          </div>
        </div>

        {/* Error Display */}
        {(error || signInError || adminError) && (
          <div className="px-3.5 py-2.5 rounded-lg bg-rose-950/50 border border-rose-800 text-xs text-rose-300">
            {adminError || signInError || error}
          </div>
        )}

        {/* Ghost availability info when older ghostless runs are present */}
        {hasGhostlessRunsInScope && (
          <div className="px-3 py-2 rounded-lg bg-slate-950/90 border border-slate-800 text-[11px] text-slate-400">
            Runs marked <span className="text-slate-300 font-semibold">No Ghost</span> were saved on an older app build. Finishing a race on the latest version saves a raceable ghost automatically.
          </div>
        )}

        {/* Leaderboard Content */}
        <div
          className="flex-1 overflow-y-auto rounded-lg bg-slate-950 border border-slate-800 p-3 flex flex-col gap-2 min-h-[220px]"
          data-testid="leaderboard-list"
        >
          {loading && entries.length === 0 && playerStats.length === 0 ? (
            <div className="text-sm text-slate-400 text-center py-10">
              Loading leaderboard times...
            </div>
          ) : viewMode === 'elo' ? (
            eloRows.length === 0 ? (
              <div className="text-sm text-slate-400 text-center py-10">
                No ranked players recorded yet. Finish a race while signed in to
                claim your Elo rating!
              </div>
            ) : (
              eloRows.slice(0, visibleLimit).map((row, idx) => {
                const isMine = user?.uid === row.uid;
                const rank = idx + 1;
                return (
                  <div
                    key={row.uid}
                    className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg border ${
                      row.isBanned
                        ? 'bg-rose-950/20 border-rose-800/60'
                        : isMine
                          ? 'bg-slate-900/95 border-amber-500/50'
                          : 'bg-slate-900 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={`w-7 text-center font-mono-tabular text-sm font-bold shrink-0 ${
                          rank === 1
                            ? 'text-amber-400'
                            : rank === 2
                              ? 'text-slate-200'
                              : rank === 3
                                ? 'text-orange-400'
                                : 'text-slate-500'
                        }`}
                      >
                        #{rank}
                      </span>
                      <span
                        className="w-3 h-3 rounded-full border border-white/25 shrink-0"
                        style={{ backgroundColor: row.carColor }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-bold text-slate-100 truncate">
                            {row.displayName}
                          </span>
                          {isMine && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                              YOU
                            </span>
                          )}
                          {row.isBanned && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-bold">
                              BANNED
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono-tabular truncate">
                          {row.firstPlaceCount} #1{' '}
                          {row.firstPlaceCount === 1 ? 'record' : 'records'} ·{' '}
                          {row.tracksRaced}{' '}
                          {row.tracksRaced === 1 ? 'track' : 'tracks'} ·{' '}
                          {row.totalRunsPosted}{' '}
                          {row.totalRunsPosted === 1 ? 'run' : 'runs'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2.5 py-1 rounded-md bg-cyan-500/15 border border-cyan-500/40 font-mono-tabular text-xs sm:text-base font-bold text-cyan-300 whitespace-nowrap">
                        {row.elo} ELO
                      </span>
                    </div>
                  </div>
                );
              })
            )
          ) : viewMode === 'all-runs' ? (
            rankedRuns.length === 0 ? (
              <div className="text-sm text-slate-400 text-center py-10">
                No runs recorded here yet. Finish a race while signed in to set
                the first time!
              </div>
            ) : (
              rankedRuns.slice(0, visibleLimit).map((entry, idx) => {
                const isMine = user?.uid === entry.playerUid;
                const rank = idx + 1;
                const playerElo =
                  statsMap.get(entry.playerUid)?.elo ??
                  ELO_CONSTANTS.DEFAULT_ELO;
                const isConfirmingDel = confirmDeleteRunId === entry.id;
                return (
                  <div
                    key={entry.id}
                    className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-lg border ${
                      isMine
                        ? 'bg-slate-900/95 border-amber-500/50'
                        : 'bg-slate-900 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-7 text-center font-mono-tabular text-sm font-bold shrink-0 ${
                          rank === 1
                            ? 'text-amber-400'
                            : rank === 2
                              ? 'text-slate-200'
                              : rank === 3
                                ? 'text-orange-400'
                                : 'text-slate-500'
                        }`}
                      >
                        #{rank}
                      </span>

                      <span
                        className="w-3 h-3 rounded-full border border-white/25 shrink-0"
                        style={{ backgroundColor: entry.carColor }}
                        aria-hidden="true"
                      />

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setSelectedPlayerUid(entry.playerUid)}
                            className="text-sm font-bold text-slate-100 hover:text-cyan-300 transition-colors truncate text-left"
                            title="Show every time for this player"
                          >
                            {entry.playerName}
                          </button>
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-cyan-300 font-mono-tabular text-[10px] font-semibold">
                            {playerElo} ELO
                          </span>
                          {isMine && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                              YOU
                            </span>
                          )}
                          {entry.usedFrenzy && (
                            <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 text-[10px] font-semibold">
                              FRENZY
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono-tabular truncate">
                          {entry.seed} · Top {Math.round(entry.maxSpeed)}
                          {entry.maxBackwardSpeed > 30
                            ? ` · Rev ${Math.round(entry.maxBackwardSpeed)}`
                            : ''}
                          {entry.createdAtMs > 0
                            ? ` · ${formatRunDate(entry.createdAtMs)}`
                            : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono-tabular text-base sm:text-lg font-bold text-amber-400">
                        {formatRaceTime(entry.timeMs)}
                      </span>
                      {entry.hasGhost ? (
                        <div className="flex items-center gap-1.5">
                          {onWatchGhost && (
                            <button
                              type="button"
                              disabled={watchingRunId === entry.id}
                              onClick={() => onWatchGhost(entry)}
                              aria-label={`Watch Ghost ${entry.playerName} ${formatRaceTime(entry.timeMs)}`}
                              title="Watch ghost replay with input keys"
                              className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-60 border border-slate-700 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                              <span>
                                {watchingRunId === entry.id ? 'Loading...' : 'Watch'}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onRaceGhost(entry)}
                            aria-label={`Race Ghost ${entry.playerName} ${formatRaceTime(entry.timeMs)}`}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold transition-colors whitespace-nowrap ${
                              pinnedGhostRunId === entry.id
                                ? 'bg-cyan-500 text-slate-950'
                                : 'bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300'
                            }`}
                          >
                            <Ghost className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {pinnedGhostRunId === entry.id
                                ? 'Target Ghost'
                                : 'Race Ghost'}
                            </span>
                          </button>
                        </div>
                      ) : entry.seed !== currentSeed ? (
                        <button
                          type="button"
                          onClick={() => onPlaySeed(entry.seed)}
                          title="Play this track (no ghost saved for this older run)"
                          className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap"
                        >
                          <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                          <span>Race</span>
                        </button>
                      ) : (
                        <span
                          title="Recorded on an older app build before ghost saving was enabled"
                          className="px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] font-medium text-slate-500 whitespace-nowrap"
                        >
                          No Ghost
                        </span>
                      )}

                      {isAdmin &&
                        onAdminDeleteRun &&
                        (isConfirmingDel ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingRunId === entry.id}
                              onClick={() => void handleAdminDelete(entry.id)}
                              className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold transition-colors"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRunId(null)}
                              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRunId(entry.id)}
                            aria-label={`Delete run by ${entry.playerName} ${formatRaceTime(entry.timeMs)}`}
                            title="Delete run (Admin)"
                            className="p-1.5 rounded bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })
            )
          ) : groupedPlayers.length === 0 ? (
            <div className="text-sm text-slate-400 text-center py-10">
              No player times recorded here yet.
            </div>
          ) : (
            groupedPlayers.slice(0, visibleLimit).map((player, idx) => {
              const isMine = user?.uid === player.playerUid;
              const playerElo =
                statsMap.get(player.playerUid)?.elo ??
                ELO_CONSTANTS.DEFAULT_ELO;
              return (
                <div
                  key={player.playerUid}
                  className={`rounded-lg border p-3 flex flex-col gap-2 ${
                    isMine
                      ? 'bg-slate-900/95 border-amber-500/50'
                      : 'bg-slate-900 border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                      <span className="font-mono-tabular text-sm font-bold text-slate-400">
                        #{idx + 1}
                      </span>
                      <span
                        className="w-3 h-3 rounded-full border border-white/25 shrink-0"
                        style={{ backgroundColor: player.carColor }}
                        aria-hidden="true"
                      />
                      <span className="text-sm font-bold text-slate-100 truncate">
                        {player.playerName}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-cyan-300 font-mono-tabular text-[10px] font-semibold">
                        {playerElo} ELO
                      </span>
                      {isMine && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                          YOU
                        </span>
                      )}
                      <span className="text-xs text-slate-400">
                        ({player.runCount}{' '}
                        {player.runCount === 1 ? 'run' : 'runs'})
                      </span>
                    </div>
                    <span className="font-mono-tabular text-base font-bold text-amber-400 shrink-0">
                      Best {formatRaceTime(player.bestTimeMs)}
                    </span>
                  </div>

                  {/* Every time recorded by this player */}
                  <div className="flex flex-wrap gap-1.5 pl-6">
                    {player.runs.map((run, rIdx) => {
                      const canRaceGhost = Boolean(run.hasGhost);
                      return canRaceGhost ? (
                        <div
                          key={run.id}
                          className={`flex items-center rounded border overflow-hidden ${
                            pinnedGhostRunId === run.id
                              ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                              : 'bg-slate-950 border-slate-800'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onRaceGhost(run)}
                            title="Race against this ghost"
                            className="px-2.5 py-1 hover:bg-slate-800 flex items-center gap-1.5 text-xs transition-colors"
                          >
                            <span className="text-slate-500 font-mono-tabular">
                              {rIdx + 1}.
                            </span>
                            <span className="font-mono-tabular font-semibold text-slate-100">
                              {formatRaceTime(run.timeMs)}
                            </span>
                            {scope === 'all' && (
                              <span className="text-[11px] text-slate-400 font-mono-tabular">
                                ({run.seed})
                              </span>
                            )}
                            {run.usedFrenzy && (
                              <span className="text-[10px] text-cyan-400 font-bold">
                                F
                              </span>
                            )}
                            <Ghost
                              className="w-3 h-3 text-cyan-400"
                              aria-hidden="true"
                            />
                          </button>
                          {onWatchGhost && (
                            <button
                              type="button"
                              disabled={watchingRunId === run.id}
                              onClick={() => onWatchGhost(run)}
                              title="Watch ghost replay & inputs"
                              aria-label={`Watch ${player.playerName} run ${rIdx + 1} (${formatRaceTime(run.timeMs)})`}
                              className="px-2 py-1 border-l border-slate-800 hover:bg-slate-800 text-sky-400 hover:text-sky-300 transition-colors flex items-center"
                            >
                              <Eye className="w-3 h-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      ) : (
                        <div
                          key={run.id}
                          title="Recorded before ghost saving was enabled"
                          className="px-2.5 py-1 rounded bg-slate-950 border border-slate-800 flex items-center gap-1.5 text-xs opacity-75"
                        >
                          <span className="text-slate-500 font-mono-tabular">
                            {rIdx + 1}.
                          </span>
                          <span className="font-mono-tabular font-semibold text-slate-100">
                            {formatRaceTime(run.timeMs)}
                          </span>
                          {scope === 'all' && (
                            <span className="text-[11px] text-slate-400 font-mono-tabular">
                              ({run.seed})
                            </span>
                          )}
                          {run.usedFrenzy && (
                            <span className="text-[10px] text-cyan-400 font-bold">
                              F
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
          {(() => {
            const total =
              viewMode === 'elo'
                ? eloRows.length
                : viewMode === 'all-runs'
                  ? rankedRuns.length
                  : groupedPlayers.length;
            const remaining = total - visibleLimit;
            if (remaining <= 0) return null;
            return (
              <button
                type="button"
                onClick={() => setVisibleLimit((v) => v + 50)}
                className="w-full py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-cyan-300 transition-colors"
              >
                Show {Math.min(50, remaining)} More ({remaining} remaining)
              </button>
            );
          })()}
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-slate-400">
            {viewMode === 'elo'
              ? `Showing ${eloRows.length} ranked ${eloRows.length === 1 ? 'player' : 'players'}`
              : `Showing ${rankedRuns.length} total ${rankedRuns.length === 1 ? 'time' : 'times'}${selectedPlayerUid ? ' for selected player' : ''}`}
          </span>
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
