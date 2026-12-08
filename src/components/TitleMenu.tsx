import type { MapMode, TrackData } from '../main/types';
import { formatRaceTime } from '../main/storage';
import {
  Calendar,
  Car,
  Compass,
  History,
  LogIn,
  Play,
  Settings,
  Shield,
  Shuffle,
  Trophy,
  User as UserIcon,
} from 'lucide-react';

interface TitleMenuProps {
  currentTrack: TrackData;
  personalBestMs: number | null;
  accountName: string | null;
  accountCarColor: string;
  accountElo: number | null;
  isAdmin: boolean;
  isBanned: boolean;
  onRaceNow: () => void;
  onOpenMode: (mode: MapMode) => void;
  onOpenLeaderboard: () => void;
  onOpenAccount: () => void;
  onOpenAdmin: () => void;
  onOpenGarage: () => void;
  onOpenSettings: () => void;
  onOpenHistory: () => void;
}

export function TitleMenu({
  currentTrack,
  personalBestMs,
  accountName,
  accountCarColor,
  accountElo,
  isAdmin,
  isBanned,
  onRaceNow,
  onOpenMode,
  onOpenLeaderboard,
  onOpenAccount,
  onOpenAdmin,
  onOpenGarage,
  onOpenSettings,
  onOpenHistory,
}: TitleMenuProps) {
  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10 pointer-events-none bg-gradient-to-r from-slate-950/65 via-slate-950/20 to-transparent">
      {/* Top Lockup, Active Track Summary & Account Trigger */}
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
        <div className="pointer-events-auto max-w-md">
          {/* Custom Inline SVG Racing Wordmark */}
          <svg
            viewBox="0 0 380 72"
            className="w-64 md:w-80 h-auto drop-shadow-[0_4px_12px_rgba(0,0,0,0.6)]"
            aria-label="Swerveline"
            role="img"
          >
            <path
              d="M8 54 L24 14 L52 14 L38 42 L58 42 L50 58 L8 58 Z"
              fill="#F59E0B"
            />
            <path
              d="M28 14 L64 14 L48 54 L36 54 Z"
              fill="#06B6D4"
              opacity="0.92"
            />
            <text
              x="76"
              y="48"
              fill="#F8FAFC"
              fontFamily="'Chakra Petch', sans-serif"
              fontWeight="700"
              fontSize="40"
              letterSpacing="2"
            >
              SWERVELINE
            </text>
          </svg>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs md:text-sm font-medium text-slate-100 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]">
            <span className="capitalize">{currentTrack.mode} Track</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{currentTrack.seed}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{currentTrack.biome}</span>
            {personalBestMs !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300 font-mono-tabular">
                  Best {formatRaceTime(personalBestMs)}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Top-Right Account & Admin Cluster */}
        <div className="pointer-events-auto self-start flex flex-wrap items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              data-testid="title-admin-button"
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-300 text-xs sm:text-sm font-bold shadow-lg transition-colors whitespace-nowrap"
            >
              <Shield className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Admin</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenAccount}
            data-testid="title-account-button"
            className="flex items-center gap-2.5 px-3.5 py-2 rounded-lg bg-slate-950/88 hover:bg-slate-900 border border-slate-700/80 text-slate-100 text-xs sm:text-sm font-semibold shadow-lg transition-colors whitespace-nowrap"
          >
            {accountName ? (
              <>
                <span
                  className="w-3 h-3 rounded-full border border-white/30 shrink-0"
                  style={{ backgroundColor: accountCarColor }}
                  aria-hidden="true"
                />
                <UserIcon className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <span className="max-w-[140px] truncate">{accountName}</span>
                {accountElo !== null && (
                  <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 font-mono-tabular text-[11px] font-bold">
                    {accountElo} ELO
                  </span>
                )}
                {isBanned && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-bold">
                    BANNED
                  </span>
                )}
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span>Account · Sign In</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Action Cluster (Left-Anchored, Leaving Center-Right 3D World Clear) */}
      <div className="flex flex-col gap-3 max-w-xs w-full pointer-events-auto my-auto">
        <button
          type="button"
          data-start="true"
          onClick={onRaceNow}
          className="flex items-center justify-between px-5 py-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 active:translate-y-0.5 text-slate-950 font-display font-bold text-lg tracking-wide shadow-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white whitespace-nowrap"
        >
          <span>Race Now</span>
          <Play className="w-5 h-5 fill-current" aria-hidden="true" />
        </button>

        <div className="grid grid-cols-1 gap-2 p-3 rounded-lg bg-slate-950/88 border border-slate-700/80 shadow-xl">
          <button
            type="button"
            onClick={() => onOpenMode('daily')}
            className="flex items-center gap-3 px-3.5 py-2.5 rounded-md bg-slate-900/90 hover:bg-slate-800 text-slate-100 text-sm font-semibold transition-colors text-left whitespace-nowrap"
          >
            <Calendar className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>Daily Map</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenMode('random')}
            className="flex items-center gap-3 px-3.5 py-2.5 rounded-md bg-slate-900/90 hover:bg-slate-800 text-slate-100 text-sm font-semibold transition-colors text-left whitespace-nowrap"
          >
            <Shuffle className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
            <span>Random Map</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenMode('seeded')}
            className="flex items-center gap-3 px-3.5 py-2.5 rounded-md bg-slate-900/90 hover:bg-slate-800 text-slate-100 text-sm font-semibold transition-colors text-left whitespace-nowrap"
          >
            <Compass className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Enter Seed</span>
          </button>

          <button
            type="button"
            onClick={onOpenLeaderboard}
            data-testid="title-leaderboard-button"
            className="flex items-center gap-3 px-3.5 py-2.5 rounded-md bg-slate-900/90 hover:bg-slate-800 text-slate-100 text-sm font-semibold transition-colors text-left whitespace-nowrap"
          >
            <Trophy className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
            <span>Leaderboard</span>
          </button>

          <div className="h-px bg-slate-800 my-0.5" />

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={onOpenGarage}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md bg-slate-900/90 hover:bg-slate-800 text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Car className="w-3.5 h-3.5 text-rose-400 shrink-0" aria-hidden="true" />
              <span>Garage</span>
            </button>
            <button
              type="button"
              onClick={onOpenHistory}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md bg-slate-900/90 hover:bg-slate-800 text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
              <span>Past Races</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md bg-slate-900/90 hover:bg-slate-800 text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Settings className="w-3.5 h-3.5 text-slate-300 shrink-0" aria-hidden="true" />
              <span>Settings</span>
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Flat Control Hint */}
      <div className="text-xs text-slate-100/90 font-medium tracking-wide drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
        WASD / Arrows Drive · Air: W/S Pitch, A/D Roll · A/D Roll Upright · Space Drift · Hold S &gt; 30 Frenzy · R Checkpoint · F Restart
      </div>
    </div>
  );
}
