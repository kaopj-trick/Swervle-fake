import {
  BLUEPRINT_LIMITS,
  groupLeaderboardByPlayer,
  sanitizeDisplayName,
  sanitizeHexColor,
  type LeaderboardEntry,
} from './leaderboard';

export const ELO_CONSTANTS = {
  DEFAULT_ELO: 1000,
  MIN_ELO: 100,
  MAX_ELO: 10000,
  MAX_RACE_DELTA: 200,
  RACES_COMPLETED_MAX: 1_000_000,
  BAN_REASON_MAX: 200,
} as const;

export const BOOTSTRAPPED_ADMIN_EMAIL = '8969985@student.triamudom.ac.th';

export function isAdminUser(
  user:
    | { email?: string | null; emailVerified?: boolean | null }
    | null
    | undefined,
  hasAdminDoc: boolean = false
): boolean {
  if (!user || user.emailVerified !== true) return false;
  if (hasAdminDoc) return true;
  return (user.email ?? '').trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
}

export interface PlayerStatsRecord {
  uid: string;
  displayName: string;
  carColor: string;
  elo: number;
  racesCompleted: number;
  isBanned: boolean;
  banReason?: string;
  isPublic: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface EloLeaderboardRow {
  uid: string;
  displayName: string;
  carColor: string;
  elo: number;
  racesCompleted: number;
  totalRunsPosted: number;
  tracksRaced: number;
  firstPlaceCount: number;
  isBanned: boolean;
  banReason?: string;
  hasStatsDoc: boolean;
}

export interface EloUpdateResult {
  previousElo: number;
  nextElo: number;
  delta: number;
  rank: number;
  totalPlayers: number;
  opponentsBeaten: number;
}

export function clampElo(raw: number): number {
  if (!Number.isFinite(raw)) return ELO_CONSTANTS.DEFAULT_ELO;
  return Math.max(
    ELO_CONSTANTS.MIN_ELO,
    Math.min(ELO_CONSTANTS.MAX_ELO, Math.round(raw))
  );
}

export function clampAdminElo(raw: number): number {
  if (!Number.isFinite(raw)) return ELO_CONSTANTS.DEFAULT_ELO;
  return Math.max(0, Math.min(ELO_CONSTANTS.MAX_ELO, Math.round(raw)));
}

export function sanitizeBanReason(raw: string | null | undefined): string {
  return (raw ?? '').trim().slice(0, ELO_CONSTANTS.BAN_REASON_MAX);
}

export function validatePlayerStatsPayload(payload: {
  uid: string;
  displayName: string;
  carColor: string;
  elo: number;
  racesCompleted: number;
  isBanned: boolean;
  banReason?: string;
  isPublic: boolean;
}): string | null {
  if (
    !payload.uid ||
    payload.uid.length > BLUEPRINT_LIMITS.UID_MAX ||
    !BLUEPRINT_LIMITS.ID_REGEX.test(payload.uid)
  ) {
    return 'Invalid player UID.';
  }
  const name = payload.displayName.trim();
  if (
    name.length < BLUEPRINT_LIMITS.DISPLAY_NAME_MIN ||
    name.length > BLUEPRINT_LIMITS.DISPLAY_NAME_MAX
  ) {
    return `Display name must be 1-${BLUEPRINT_LIMITS.DISPLAY_NAME_MAX} characters.`;
  }
  if (!BLUEPRINT_LIMITS.HEX_COLOR_REGEX.test(payload.carColor)) {
    return 'Invalid car color hex.';
  }
  if (
    !Number.isFinite(payload.elo) ||
    payload.elo < 0 ||
    payload.elo > ELO_CONSTANTS.MAX_ELO
  ) {
    return `Elo must be between 0 and ${ELO_CONSTANTS.MAX_ELO}.`;
  }
  if (
    !Number.isFinite(payload.racesCompleted) ||
    payload.racesCompleted < 0 ||
    payload.racesCompleted > ELO_CONSTANTS.RACES_COMPLETED_MAX
  ) {
    return 'Invalid racesCompleted count.';
  }
  if (typeof payload.isBanned !== 'boolean') {
    return 'Invalid ban flag.';
  }
  if (
    payload.banReason !== undefined &&
    (typeof payload.banReason !== 'string' ||
      payload.banReason.length > ELO_CONSTANTS.BAN_REASON_MAX)
  ) {
    return `Ban reason must be at most ${ELO_CONSTANTS.BAN_REASON_MAX} characters.`;
  }
  if (payload.isPublic !== true) {
    return 'Player stats must be public.';
  }
  return null;
}

/**
 * Computes how a player's Elo changes based on their placement on the track
 * leaderboard against all other ranked players on the same seed.
 */
export function calculateLeaderboardEloUpdate(params: {
  currentElo: number;
  playerUid: string;
  seed: string;
  newTimeMs: number;
  leaderboardEntries: LeaderboardEntry[];
  playerStatsMap: ReadonlyMap<string, PlayerStatsRecord>;
}): EloUpdateResult {
  const currentElo = clampElo(params.currentElo);
  const grouped = groupLeaderboardByPlayer(params.leaderboardEntries, params.seed);

  const hadPriorRunOnTrack = grouped.some(
    (g) => g.playerUid === params.playerUid
  );
  const opponents = grouped.filter((g) => g.playerUid !== params.playerUid);

  const fasterOpponents = opponents.filter(
    (o) => o.bestTimeMs < params.newTimeMs
  ).length;
  const beatenOpponents = opponents.filter(
    (o) => o.bestTimeMs > params.newTimeMs
  ).length;
  const rank = 1 + fasterOpponents;
  const totalPlayers = opponents.length + 1;

  if (opponents.length === 0) {
    // First-ever completion on a solo track awards a one-time +5 calibration;
    // repeat solo runs on an empty track do not farm Elo.
    const rawDelta = hadPriorRunOnTrack ? 0 : 5;
    const nextElo = clampElo(currentElo + rawDelta);
    return {
      previousElo: currentElo,
      nextElo,
      delta: nextElo - currentElo,
      rank: 1,
      totalPlayers: 1,
      opponentsBeaten: 0,
    };
  }

  let expectedSum = 0;
  let actualSum = 0;
  for (const opp of opponents) {
    const oppElo = clampElo(
      params.playerStatsMap.get(opp.playerUid)?.elo ?? ELO_CONSTANTS.DEFAULT_ELO
    );
    const expected = 1 / (1 + Math.pow(10, (oppElo - currentElo) / 400));
    const actual =
      params.newTimeMs < opp.bestTimeMs
        ? 1
        : params.newTimeMs === opp.bestTimeMs
          ? 0.5
          : 0;
    expectedSum += expected;
    actualSum += actual;
  }

  const expectedAvg = expectedSum / opponents.length;
  const actualAvg = actualSum / opponents.length;
  const kFactor = Math.min(56, 24 + 4 * Math.min(opponents.length, 8));
  let rawDelta = Math.round(kFactor * (actualAvg - expectedAvg));

  if (rank === 1 && rawDelta < 4) {
    rawDelta = 4;
  }
  rawDelta = Math.max(
    -ELO_CONSTANTS.MAX_RACE_DELTA,
    Math.min(ELO_CONSTANTS.MAX_RACE_DELTA, rawDelta)
  );

  const nextElo = clampElo(currentElo + rawDelta);
  return {
    previousElo: currentElo,
    nextElo,
    delta: nextElo - currentElo,
    rank,
    totalPlayers,
    opponentsBeaten: beatenOpponents,
  };
}

/**
 * Merges persisted PlayerStats documents with leaderboard run summaries so
 * every active player appears in Elo Rankings and Admin moderation lists.
 */
export function buildEloLeaderboard(
  playerStatsList: PlayerStatsRecord[],
  entries: LeaderboardEntry[],
  options?: { includeBanned?: boolean }
): EloLeaderboardRow[] {
  const includeBanned = Boolean(options?.includeBanned);
  const statsByUid = new Map<string, PlayerStatsRecord>();
  for (const s of playerStatsList) {
    statsByUid.set(s.uid, s);
  }

  const runsByUid = new Map<string, LeaderboardEntry[]>();
  const seeds = new Set<string>();
  for (const entry of entries) {
    seeds.add(entry.seed);
    const arr = runsByUid.get(entry.playerUid);
    if (arr) {
      arr.push(entry);
    } else {
      runsByUid.set(entry.playerUid, [entry]);
    }
  }

  const firstPlaceCounts = new Map<string, number>();
  for (const seed of seeds) {
    const grouped = groupLeaderboardByPlayer(entries, seed);
    if (grouped.length > 0) {
      const winnerUid = grouped[0].playerUid;
      firstPlaceCounts.set(winnerUid, (firstPlaceCounts.get(winnerUid) ?? 0) + 1);
    }
  }

  const allUids = new Set<string>([
    ...statsByUid.keys(),
    ...runsByUid.keys(),
  ]);

  const rows: EloLeaderboardRow[] = [];
  for (const uid of allUids) {
    const stats = statsByUid.get(uid);
    const runs = runsByUid.get(uid) ?? [];
    let latestRun: LeaderboardEntry | null = null;
    const playerSeeds = new Set<string>();
    for (const r of runs) {
      playerSeeds.add(r.seed);
      if (!latestRun || r.createdAtMs >= latestRun.createdAtMs) {
        latestRun = r;
      }
    }

    const isBanned = stats?.isBanned ?? false;
    if (!includeBanned && isBanned) continue;

    rows.push({
      uid,
      displayName: sanitizeDisplayName(
        stats?.displayName ?? latestRun?.playerName ?? 'Driver'
      ),
      carColor: sanitizeHexColor(stats?.carColor ?? latestRun?.carColor),
      elo: stats ? stats.elo : ELO_CONSTANTS.DEFAULT_ELO,
      racesCompleted: Math.max(stats?.racesCompleted ?? 0, runs.length),
      totalRunsPosted: runs.length,
      tracksRaced: playerSeeds.size,
      firstPlaceCount: firstPlaceCounts.get(uid) ?? 0,
      isBanned,
      banReason: stats?.banReason,
      hasStatsDoc: Boolean(stats),
    });
  }

  rows.sort((a, b) => {
    if (b.elo !== a.elo) return b.elo - a.elo;
    if (b.firstPlaceCount !== a.firstPlaceCount) {
      return b.firstPlaceCount - a.firstPlaceCount;
    }
    if (b.racesCompleted !== a.racesCompleted) {
      return b.racesCompleted - a.racesCompleted;
    }
    return a.displayName.localeCompare(b.displayName);
  });

  return rows;
}
