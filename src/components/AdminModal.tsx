import { useMemo, useState } from 'react';
import {
  Ban,
  Check,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import {
  ELO_CONSTANTS,
  buildEloLeaderboard,
  type EloLeaderboardRow,
  type PlayerStatsRecord,
} from '../main/elo';
import {
  filterAndSortLeaderboard,
  type LeaderboardEntry,
} from '../main/leaderboard';
import { formatRaceTime } from '../main/storage';

interface AdminModalProps {
  currentUserUid: string;
  entries: LeaderboardEntry[];
  playerStats: PlayerStatsRecord[];
  onDeleteRun: (runId: string) => Promise<void>;
  onDeletePlayerRuns: (playerUid: string, runIds: string[]) => Promise<void>;
  onSetPlayerBan: (
    player: EloLeaderboardRow,
    isBanned: boolean,
    reason?: string
  ) => Promise<void>;
  onSetPlayerElo: (player: EloLeaderboardRow, elo: number) => Promise<void>;
  onClose: () => void;
}

type AdminTab = 'players' | 'runs';

export function AdminModal({
  currentUserUid,
  entries,
  playerStats,
  onDeleteRun,
  onDeletePlayerRuns,
  onSetPlayerBan,
  onSetPlayerElo,
  onClose,
}: AdminModalProps) {
  const [tab, setTab] = useState<AdminTab>('players');
  const [queryText, setQueryText] = useState('');
  const [eloDrafts, setEloDrafts] = useState<Record<string, string>>({});
  const [banningUid, setBanningUid] = useState<string | null>(null);
  const [banReasonDraft, setBanReasonDraft] = useState('');
  const [confirmDeleteRunId, setConfirmDeleteRunId] = useState<string | null>(
    null
  );
  const [confirmDeletePlayerUid, setConfirmDeletePlayerUid] = useState<
    string | null
  >(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const allPlayers = useMemo(
    () => buildEloLeaderboard(playerStats, entries, { includeBanned: true }),
    [playerStats, entries]
  );

  const filteredPlayers = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return allPlayers;
    return allPlayers.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        p.uid.toLowerCase().includes(q)
    );
  }, [allPlayers, queryText]);

  const sortedRuns = useMemo(() => {
    const all = filterAndSortLeaderboard(entries);
    const q = queryText.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (r) =>
        r.playerName.toLowerCase().includes(q) ||
        r.seed.toLowerCase().includes(q) ||
        r.playerUid.toLowerCase().includes(q)
    );
  }, [entries, queryText]);

  const runsByUid = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const r of entries) {
      const list = map.get(r.playerUid);
      if (list) list.push(r.id);
      else map.set(r.playerUid, [r.id]);
    }
    return map;
  }, [entries]);

  const handleSaveElo = async (player: EloLeaderboardRow) => {
    const raw = eloDrafts[player.uid] ?? String(player.elo);
    const parsed = Number(raw);
    if (
      !Number.isFinite(parsed) ||
      parsed < 0 ||
      parsed > ELO_CONSTANTS.MAX_ELO
    ) {
      setErrorMsg(`Elo must be between 0 and ${ELO_CONSTANTS.MAX_ELO}.`);
      return;
    }
    setBusyKey(`elo:${player.uid}`);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onSetPlayerElo(player, Math.round(parsed));
      setStatusMsg(
        `Updated ${player.displayName}'s Elo to ${Math.round(parsed)}.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to update player Elo.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmBan = async (player: EloLeaderboardRow) => {
    setBusyKey(`ban:${player.uid}`);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onSetPlayerBan(player, true, banReasonDraft);
      setBanningUid(null);
      setBanReasonDraft('');
      setStatusMsg(`Banned ${player.displayName} from submitting runs.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ban action failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUnban = async (player: EloLeaderboardRow) => {
    setBusyKey(`ban:${player.uid}`);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onSetPlayerBan(player, false);
      setStatusMsg(`Unbanned ${player.displayName}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unban action failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteSingleRun = async (run: LeaderboardEntry) => {
    setBusyKey(`run:${run.id}`);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onDeleteRun(run.id);
      setConfirmDeleteRunId(null);
      setStatusMsg(
        `Deleted ${run.playerName}'s ${formatRaceTime(run.timeMs)} run on ${run.seed}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete run.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteAllPlayerRuns = async (player: EloLeaderboardRow) => {
    const runIds = runsByUid.get(player.uid) ?? [];
    if (runIds.length === 0) return;
    setBusyKey(`delruns:${player.uid}`);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onDeletePlayerRuns(player.uid, runIds);
      setConfirmDeletePlayerUid(null);
      setStatusMsg(
        `Deleted ${runIds.length} ${runIds.length === 1 ? 'run' : 'runs'} by ${player.displayName}.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to delete player runs.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-950/80"
      role="dialog"
      aria-modal="true"
      aria-label="Admin Moderation Panel"
    >
      <div className="w-full max-w-3xl rounded-xl bg-slate-900 border border-amber-500/40 shadow-2xl p-5 sm:p-6 flex flex-col gap-4 max-h-[90vh]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5 text-amber-400" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-50 leading-none">
                Admin Controls
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Manage player Elo ratings, ban or unban accounts, and delete
                leaderboard runs.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin panel"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs & Search */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setTab('players');
                setQueryText('');
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'players'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Players &amp; Elo ({allPlayers.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('runs');
                setQueryText('');
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'runs'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Leaderboard Runs ({entries.length})
            </button>
          </div>

          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              aria-label={
                tab === 'players'
                  ? 'Search players by name or UID'
                  : 'Search runs by player or seed'
              }
              placeholder={
                tab === 'players'
                  ? 'Search player or UID...'
                  : 'Search player or seed...'
              }
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-400"
            />
          </div>
        </div>

        {/* Feedback Banners */}
        {errorMsg && (
          <div className="px-3.5 py-2 rounded-lg bg-rose-950/60 border border-rose-700 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div className="px-3.5 py-2 rounded-lg bg-emerald-950/60 border border-emerald-700 text-xs text-emerald-200">
            {statusMsg}
          </div>
        )}

        {/* List Content */}
        <div className="flex-1 overflow-y-auto rounded-lg bg-slate-950 border border-slate-800 p-3 flex flex-col gap-2.5 min-h-[240px]">
          {tab === 'players' ? (
            filteredPlayers.length === 0 ? (
              <div className="text-sm text-slate-400 text-center py-10">
                No matching players found.
              </div>
            ) : (
              filteredPlayers.map((player) => {
                const isSelf = player.uid === currentUserUid;
                const playerRunIds = runsByUid.get(player.uid) ?? [];
                const eloValue = eloDrafts[player.uid] ?? String(player.elo);
                const isBanFormOpen = banningUid === player.uid;
                const isConfirmingDelRuns =
                  confirmDeletePlayerUid === player.uid;

                return (
                  <div
                    key={player.uid}
                    className={`rounded-lg border p-3 flex flex-col gap-2.5 ${
                      player.isBanned
                        ? 'bg-rose-950/20 border-rose-800/60'
                        : 'bg-slate-900 border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full border border-white/25 shrink-0"
                          style={{ backgroundColor: player.carColor }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-slate-100 truncate">
                              {player.displayName}
                            </span>
                            {isSelf && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                                YOU (ADMIN)
                              </span>
                            )}
                            {player.isBanned && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-bold">
                                BANNED
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono-tabular truncate">
                            {playerRunIds.length} runs · {player.firstPlaceCount}{' '}
                            #1 records · UID {player.uid.slice(0, 12)}...
                          </div>
                          {player.isBanned && player.banReason && (
                            <div className="text-[11px] text-rose-300 mt-0.5">
                              Reason: {player.banReason}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Elo Setter & Moderation Buttons */}
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1 bg-slate-950 border border-slate-700 rounded-md px-2 py-1">
                          <Trophy
                            className="w-3.5 h-3.5 text-amber-400 shrink-0"
                            aria-hidden="true"
                          />
                          <input
                            type="number"
                            min={0}
                            max={ELO_CONSTANTS.MAX_ELO}
                            aria-label={`Set Elo for ${player.displayName}`}
                            value={eloValue}
                            onChange={(e) =>
                              setEloDrafts((prev) => ({
                                ...prev,
                                [player.uid]: e.target.value,
                              }))
                            }
                            className="w-16 bg-transparent text-xs font-mono-tabular font-bold text-slate-100 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyKey === `elo:${player.uid}`}
                            onClick={() => void handleSaveElo(player)}
                            className="px-2 py-0.5 rounded bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-[11px] font-bold transition-colors"
                          >
                            Set Elo
                          </button>
                        </div>

                        {!isSelf &&
                          (player.isBanned ? (
                            <button
                              type="button"
                              disabled={busyKey === `ban:${player.uid}`}
                              onClick={() => void handleUnban(player)}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition-colors"
                            >
                              <ShieldCheck
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                              <span>Unban</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setBanningUid(
                                  isBanFormOpen ? null : player.uid
                                );
                                setBanReasonDraft('');
                              }}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-semibold transition-colors"
                            >
                              <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Ban</span>
                            </button>
                          ))}

                        {playerRunIds.length > 0 &&
                          (isConfirmingDelRuns ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busyKey === `delruns:${player.uid}`}
                                onClick={() =>
                                  void handleDeleteAllPlayerRuns(player)
                                }
                                className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold transition-colors"
                              >
                                Confirm ({playerRunIds.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePlayerUid(null)}
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDeletePlayerUid(player.uid)
                              }
                              aria-label={`Delete all runs by ${player.displayName}`}
                              className="flex items-center gap-1 px-2 py-1.5 rounded-md bg-slate-800 hover:bg-rose-950/60 border border-slate-700 hover:border-rose-700 text-slate-300 hover:text-rose-300 text-xs font-semibold transition-colors"
                            >
                              <Trash2
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                              <span>Clear Runs</span>
                            </button>
                          ))}
                      </div>
                    </div>

                    {/* Inline Ban Reason Confirmation */}
                    {isBanFormOpen && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
                        <input
                          type="text"
                          maxLength={ELO_CONSTANTS.BAN_REASON_MAX}
                          value={banReasonDraft}
                          onChange={(e) => setBanReasonDraft(e.target.value)}
                          placeholder="Optional ban reason (e.g. cheated run)..."
                          className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded bg-slate-950 border border-rose-700/70 text-xs text-slate-100 focus:outline-none focus:border-rose-400"
                        />
                        <button
                          type="button"
                          disabled={busyKey === `ban:${player.uid}`}
                          onClick={() => void handleConfirmBan(player)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold transition-colors"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Confirm Ban</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setBanningUid(null)}
                          className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )
          ) : sortedRuns.length === 0 ? (
            <div className="text-sm text-slate-400 text-center py-10">
              No matching runs found.
            </div>
          ) : (
            sortedRuns.map((run) => {
              const confirming = confirmDeleteRunId === run.id;
              return (
                <div
                  key={run.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-900 border border-slate-800"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full border border-white/25 shrink-0"
                      style={{ backgroundColor: run.carColor }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-100 truncate">
                        {run.playerName}{' '}
                        <span className="font-mono-tabular text-amber-400 ml-1">
                          {formatRaceTime(run.timeMs)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono-tabular truncate">
                        {run.seed} · Top {Math.round(run.maxSpeed)}
                        {run.usedFrenzy ? ' · Frenzy' : ''}
                      </div>
                    </div>
                  </div>

                  {confirming ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyKey === `run:${run.id}`}
                        onClick={() => void handleDeleteSingleRun(run)}
                        className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-colors"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteRunId(null)}
                        className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteRunId(run.id)}
                      aria-label={`Delete run ${run.playerName} ${formatRaceTime(run.timeMs)}`}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-semibold transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="flex justify-end">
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
