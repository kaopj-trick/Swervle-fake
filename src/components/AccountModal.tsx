import { useEffect, useState } from 'react';
import {
  Ban,
  LogIn,
  LogOut,
  Save,
  Shield,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { ELO_CONSTANTS, type PlayerStatsRecord } from '../main/elo';
import {
  BLUEPRINT_LIMITS,
  formatFirebaseAuthError,
  type LeaderboardEntry,
  type UserProfile,
} from '../main/leaderboard';
import { formatRaceTime } from '../main/storage';

interface AccountModalProps {
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  playerStats: PlayerStatsRecord | null;
  isAdmin: boolean;
  carColor: string;
  entries: LeaderboardEntry[];
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onUpdateProfile: (displayName: string) => Promise<void>;
  onOpenAdmin?: () => void;
  onClose: () => void;
}

export function AccountModal({
  authReady,
  user,
  profile,
  playerStats,
  isAdmin,
  carColor,
  entries,
  onSignIn,
  onSignOut,
  onUpdateProfile,
  onOpenAdmin,
  onClose,
}: AccountModalProps) {
  const [nameInput, setNameInput] = useState(
    profile?.displayName ?? user?.displayName ?? ''
  );
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNameInput(profile?.displayName ?? user?.displayName ?? '');
  }, [profile?.displayName, user?.displayName]);

  const myRuns = user
    ? entries
        .filter((e) => e.playerUid === user.uid)
        .slice()
        .sort((a, b) => a.timeMs - b.timeMs)
    : [];

  const handleSignInClick = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      await onSignIn();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setError('Please enter a driver name.');
      return;
    }
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      await onUpdateProfile(trimmed);
      setStatus('Driver profile saved.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not update driver name.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSignOutClick = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      await onSignOut();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-out failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-label="Racer Account"
    >
      <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center">
              <UserIcon className="w-5 h-5 text-amber-400" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-50 leading-none">
                Racer Account
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Sync your driver name and post times to the leaderboard.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!authReady ? (
          <div className="py-8 text-center text-sm text-slate-400">
            Checking account session...
          </div>
        ) : !user ? (
          <div className="flex flex-col gap-4 p-4 rounded-lg bg-slate-950 border border-slate-800">
            <div className="flex items-start gap-2.5 text-xs text-slate-300 leading-relaxed">
              <ShieldCheck
                className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                Sign in with Google to create your Swerveline driver account. Every
                completed race time is automatically submitted to the global
                leaderboard under your driver name.
              </span>
            </div>

            <button
              type="button"
              onClick={handleSignInClick}
              disabled={busy}
              data-testid="google-signin-button"
              className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-display font-bold text-base transition-colors"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Signing in...' : 'Sign in with Google'}</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {/* Signed-in Identity Summary */}
            <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="w-4 h-4 rounded-full border border-white/30 shrink-0"
                  style={{ backgroundColor: profile?.carColor ?? carColor }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-100 truncate">
                    {profile?.displayName ?? user.displayName ?? 'Driver'}
                  </div>
                  <div className="text-xs text-slate-400 truncate">
                    {user.email}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {isAdmin && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-bold">
                    Admin
                  </span>
                )}
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-semibold">
                  Signed In
                </span>
              </div>
            </div>

            {playerStats?.isBanned && (
              <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-700 flex items-start gap-2 text-xs text-rose-200">
                <Ban className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="font-bold">Account Banned</div>
                  <div className="text-rose-300 mt-0.5">
                    {playerStats.banReason
                      ? `Reason: ${playerStats.banReason}. `
                      : ''}
                    Leaderboard and ghost submissions are disabled for this account.
                  </div>
                </div>
              </div>
            )}

            {/* Edit Driver Name */}
            <form onSubmit={handleSaveName} className="flex flex-col gap-2">
              <label
                htmlFor="driver-name-input"
                className="text-xs font-semibold text-slate-300"
              >
                Driver Name (shown on Leaderboard)
              </label>
              <div className="flex gap-2">
                <input
                  id="driver-name-input"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.DISPLAY_NAME_MAX}
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Enter driver name..."
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-sm focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Save</span>
                </button>
              </div>
            </form>

            {/* Personal Account Stats */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] text-slate-400">Elo Rating</div>
                <div className="font-mono-tabular text-lg font-bold text-cyan-400 mt-0.5">
                  {playerStats?.elo ?? ELO_CONSTANTS.DEFAULT_ELO}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] text-slate-400">Posted Runs</div>
                <div className="font-mono-tabular text-lg font-bold text-slate-100 mt-0.5">
                  {myRuns.length}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                <div className="text-[11px] text-slate-400">Fastest Time</div>
                <div className="font-mono-tabular text-base font-bold text-amber-400 mt-1">
                  {myRuns.length > 0 ? formatRaceTime(myRuns[0].timeMs) : '--:--.---'}
                </div>
              </div>
            </div>

            {isAdmin && onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="flex items-center justify-center gap-2 w-full py-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-300 text-sm font-bold transition-colors"
              >
                <Shield className="w-4 h-4" aria-hidden="true" />
                <span>Open Admin Controls</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSignOutClick}
              disabled={busy}
              className="flex items-center justify-center gap-2 w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-rose-300 text-sm font-semibold transition-colors"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        )}

        {error && (
          <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-800/60 rounded-lg px-3 py-2">
            {error}
          </p>
        )}
        {status && (
          <p className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-800/60 rounded-lg px-3 py-2">
            {status}
          </p>
        )}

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
