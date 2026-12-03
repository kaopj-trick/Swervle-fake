import type { BiomeType, MapMode } from './types';

export const BLUEPRINT_LIMITS = {
  UID_MAX: 128,
  ID_REGEX: /^[a-zA-Z0-9_\-]+$/,
  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 32,
  HEX_COLOR_REGEX: /^#[0-9a-fA-F]{6}$/,
  SEED_MAX: 64,
  SEED_REGEX: /^[a-zA-Z0-9_\- ]+$/,
  TIME_MS_MAX: 36_000_000,
  SPEED_MAX: 50_000,
} as const;

export interface UserProfile {
  uid: string;
  displayName: string;
  carColor: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LeaderboardEntry {
  id: string;
  playerUid: string;
  playerName: string;
  carColor: string;
  seed: string;
  mode: MapMode;
  biome: BiomeType;
  timeMs: number;
  maxSpeed: number;
  maxBackwardSpeed: number;
  usedFrenzy: boolean;
  isPublic: boolean;
  createdAtMs: number;
}

export interface PlayerLeaderboardSummary {
  playerUid: string;
  playerName: string;
  carColor: string;
  bestTimeMs: number;
  runCount: number;
  runs: LeaderboardEntry[];
}

export function sanitizeDisplayName(raw: string | null | undefined): string {
  const cleaned = (raw ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'Driver';
  return cleaned.slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);
}

export function sanitizeHexColor(raw: string | null | undefined): string {
  const val = (raw ?? '').trim();
  if (BLUEPRINT_LIMITS.HEX_COLOR_REGEX.test(val)) {
    return val.toUpperCase();
  }
  return '#EF4444';
}

export function sanitizeSeedForFirestore(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_\- ]/g, '-')
    .slice(0, BLUEPRINT_LIMITS.SEED_MAX);
  return cleaned || 'CUSTOM-TRACK';
}

export interface UserProfileWritePayload {
  uid: string;
  displayName: string;
  carColor: string;
}

export interface RaceTimeWritePayload {
  playerUid: string;
  playerName: string;
  carColor: string;
  seed: string;
  mode: MapMode;
  biome: BiomeType;
  timeMs: number;
  maxSpeed: number;
  maxBackwardSpeed: number;
  usedFrenzy: boolean;
  isPublic: true;
}

export function validateUserProfilePayload(
  payload: UserProfileWritePayload
): string | null {
  if (
    !payload.uid ||
    payload.uid.length > BLUEPRINT_LIMITS.UID_MAX ||
    !BLUEPRINT_LIMITS.ID_REGEX.test(payload.uid)
  ) {
    return 'Invalid user ID.';
  }
  const name = payload.displayName.trim();
  if (
    name.length < BLUEPRINT_LIMITS.DISPLAY_NAME_MIN ||
    name.length > BLUEPRINT_LIMITS.DISPLAY_NAME_MAX
  ) {
    return `Driver name must be 1-${BLUEPRINT_LIMITS.DISPLAY_NAME_MAX} characters.`;
  }
  if (!BLUEPRINT_LIMITS.HEX_COLOR_REGEX.test(payload.carColor)) {
    return 'Invalid car color hex.';
  }
  return null;
}

export function validateRaceTimePayload(
  payload: RaceTimeWritePayload
): string | null {
  if (
    !payload.playerUid ||
    payload.playerUid.length > BLUEPRINT_LIMITS.UID_MAX ||
    !BLUEPRINT_LIMITS.ID_REGEX.test(payload.playerUid)
  ) {
    return 'Invalid player ID.';
  }
  if (
    payload.playerName.length < BLUEPRINT_LIMITS.DISPLAY_NAME_MIN ||
    payload.playerName.length > BLUEPRINT_LIMITS.DISPLAY_NAME_MAX
  ) {
    return 'Invalid player name length.';
  }
  if (!BLUEPRINT_LIMITS.HEX_COLOR_REGEX.test(payload.carColor)) {
    return 'Invalid car color.';
  }
  if (
    !payload.seed ||
    payload.seed.length > BLUEPRINT_LIMITS.SEED_MAX ||
    !BLUEPRINT_LIMITS.SEED_REGEX.test(payload.seed)
  ) {
    return 'Invalid track seed.';
  }
  if (!['daily', 'random', 'seeded'].includes(payload.mode)) {
    return 'Invalid map mode.';
  }
  if (!['canyon', 'alpine', 'highlands', 'coastal'].includes(payload.biome)) {
    return 'Invalid biome.';
  }
  if (
    !Number.isFinite(payload.timeMs) ||
    payload.timeMs <= 0 ||
    payload.timeMs > BLUEPRINT_LIMITS.TIME_MS_MAX
  ) {
    return 'Invalid race time.';
  }
  if (
    !Number.isFinite(payload.maxSpeed) ||
    payload.maxSpeed < 0 ||
    payload.maxSpeed > BLUEPRINT_LIMITS.SPEED_MAX ||
    !Number.isFinite(payload.maxBackwardSpeed) ||
    payload.maxBackwardSpeed < 0 ||
    payload.maxBackwardSpeed > BLUEPRINT_LIMITS.SPEED_MAX
  ) {
    return 'Invalid speed telemetry.';
  }
  if (payload.isPublic !== true) {
    return 'Leaderboard entries must be public.';
  }
  return null;
}

export function filterAndSortLeaderboard(
  entries: LeaderboardEntry[],
  options?: {
    seedFilter?: string | null;
    playerUidFilter?: string | null;
  }
): LeaderboardEntry[] {
  const seed = options?.seedFilter?.trim() || null;
  const playerUid = options?.playerUidFilter?.trim() || null;

  return entries
    .filter((entry) => {
      if (seed && entry.seed !== seed) return false;
      if (playerUid && entry.playerUid !== playerUid) return false;
      return true;
    })
    .slice()
    .sort((a, b) => {
      if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
      return a.createdAtMs - b.createdAtMs;
    });
}

export function groupLeaderboardByPlayer(
  entries: LeaderboardEntry[],
  seedFilter?: string | null
): PlayerLeaderboardSummary[] {
  const filtered = filterAndSortLeaderboard(entries, { seedFilter });
  const byPlayer = new Map<string, LeaderboardEntry[]>();

  for (const entry of filtered) {
    const list = byPlayer.get(entry.playerUid);
    if (list) {
      list.push(entry);
    } else {
      byPlayer.set(entry.playerUid, [entry]);
    }
  }

  const summaries: PlayerLeaderboardSummary[] = [];
  for (const [playerUid, runs] of byPlayer.entries()) {
    // Runs are already sorted fastest-first; pick latest display name/color from newest run
    let latest = runs[0];
    for (const r of runs) {
      if (r.createdAtMs >= latest.createdAtMs) latest = r;
    }
    summaries.push({
      playerUid,
      playerName: latest.playerName,
      carColor: latest.carColor,
      bestTimeMs: runs[0].timeMs,
      runCount: runs.length,
      runs,
    });
  }

  summaries.sort((a, b) => a.bestTimeMs - b.bestTimeMs);
  return summaries;
}

export function formatFirebaseAuthError(
  error: unknown,
  currentHost?: string
): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const host =
    currentHost ||
    (typeof window !== 'undefined' ? window.location.hostname : '');

  if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
    return host
      ? `Domain "${host}" is not authorized for Google Sign-In. Add "${host}" in Firebase Console -> Authentication -> Settings -> Authorized domains.`
      : 'This domain is not authorized in Firebase Console -> Authentication -> Settings -> Authorized domains.';
  }
  if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
    return 'Sign-in popup was blocked by your browser. Allow popups for this site and try signing in again.';
  }
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request'
  ) {
    return 'Sign-in window was closed before completing. Click Sign in with Google to try again.';
  }
  if (
    code === 'auth/operation-not-allowed' ||
    msg.includes('operation-not-allowed')
  ) {
    return 'Google Sign-In is disabled in Firebase Console. Enable Google under Authentication -> Sign-in method.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting Firebase Authentication. Check your internet connection and retry.';
  }
  return msg || 'Sign-in failed. Please try again.';
}

