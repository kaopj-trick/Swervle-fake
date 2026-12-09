import type {
  BiomeType,
  GhostFrame,
  GhostRecording,
  MapMode,
  RaceRecord,
} from './types';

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
  GHOST_FRAMES_MAX: 1200,
  GHOST_FRAMES_UPLOAD_TARGET: 900,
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
  hasGhost?: boolean;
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
  hasGhost?: boolean;
}

export interface RaceGhostWritePayload {
  runId: string;
  playerUid: string;
  playerName: string;
  carColor: string;
  seed: string;
  timeMs: number;
  frames: GhostFrame[];
  isPublic: true;
}

export interface RaceGhostInputsWritePayload {
  runId: string;
  playerUid: string;
  seed: string;
  keyMasks: number[];
  isPublic: true;
}

function roundNum(val: number, factor: number): number {
  return Math.round(val * factor) / factor;
}

export function sanitizeGhostFrame(frame: GhostFrame): GhostFrame | null {
  if (
    !Number.isFinite(frame.t) ||
    frame.t < 0 ||
    frame.t > 36000 ||
    !Number.isFinite(frame.x) ||
    !Number.isFinite(frame.y) ||
    !Number.isFinite(frame.z) ||
    !Number.isFinite(frame.yaw) ||
    !Number.isFinite(frame.pitch) ||
    !Number.isFinite(frame.roll) ||
    !Number.isFinite(frame.steerAngle)
  ) {
    return null;
  }
  const hasKeys = frame.keys !== undefined;
  if (
    hasKeys &&
    (typeof frame.keys !== 'number' ||
      !Number.isInteger(frame.keys) ||
      frame.keys < 0 ||
      frame.keys > 31)
  ) {
    return null;
  }
  const clean: GhostFrame = {
    t: roundNum(frame.t, 1000),
    x: roundNum(frame.x, 100),
    y: roundNum(frame.y, 100),
    z: roundNum(frame.z, 100),
    yaw: roundNum(frame.yaw, 1000),
    pitch: roundNum(frame.pitch, 1000),
    roll: roundNum(frame.roll, 1000),
    steerAngle: roundNum(frame.steerAngle, 1000),
    frenzyMode: Boolean(frame.frenzyMode),
  };
  if (hasKeys) {
    clean.keys = frame.keys;
  }
  return clean;
}

/**
 * Compresses and downsamples ghost frames cleanly for Firestore storage while
 * strictly preserving the start and finish poses and staying within blueprint bounds.
 */
export function prepareGhostFramesForFirestore(
  frames: GhostFrame[],
  maxFrames: number = BLUEPRINT_LIMITS.GHOST_FRAMES_UPLOAD_TARGET
): GhostFrame[] {
  const cap = Math.max(2, Math.min(BLUEPRINT_LIMITS.GHOST_FRAMES_MAX, maxFrames));
  const clean: GhostFrame[] = [];
  for (const f of frames) {
    const sf = sanitizeGhostFrame(f);
    if (sf) clean.push(sf);
  }
  if (clean.length <= cap) return clean;

  const sampled: GhostFrame[] = [];
  const lastIdx = clean.length - 1;
  for (let i = 0; i < cap; i++) {
    const idx = Math.round((i / (cap - 1)) * lastIdx);
    sampled.push(clean[idx]);
  }
  return sampled;
}

/**
 * Strips input bitmasks from ghost frames so raceGhosts/{runId} stores poses only,
 * and returns a parallel keyMasks array (or null if no keys were recorded) for
 * lazy-loaded storage in raceGhostInputs/{runId}.
 */
export function splitGhostFramesAndInputMasks(frames: GhostFrame[]): {
  poseFrames: GhostFrame[];
  keyMasks: number[] | null;
} {
  let hasAnyKeys = false;
  const poseFrames: GhostFrame[] = [];
  const masks: number[] = [];

  for (const f of frames) {
    const { keys, ...poseOnly } = f;
    poseFrames.push(poseOnly);
    if (
      typeof keys === 'number' &&
      Number.isInteger(keys) &&
      keys >= 0 &&
      keys <= 31
    ) {
      hasAnyKeys = true;
      masks.push(keys);
    } else {
      masks.push(0);
    }
  }

  return {
    poseFrames,
    keyMasks: hasAnyKeys ? masks : null,
  };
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

export function validateRaceGhostPayload(
  payload: RaceGhostWritePayload
): string | null {
  if (
    !payload.runId ||
    payload.runId.length > BLUEPRINT_LIMITS.UID_MAX ||
    !BLUEPRINT_LIMITS.ID_REGEX.test(payload.runId)
  ) {
    return 'Invalid ghost run ID.';
  }
  if (
    !payload.playerUid ||
    payload.playerUid.length > BLUEPRINT_LIMITS.UID_MAX ||
    !BLUEPRINT_LIMITS.ID_REGEX.test(payload.playerUid)
  ) {
    return 'Invalid ghost player ID.';
  }
  if (
    payload.playerName.length < BLUEPRINT_LIMITS.DISPLAY_NAME_MIN ||
    payload.playerName.length > BLUEPRINT_LIMITS.DISPLAY_NAME_MAX
  ) {
    return 'Invalid ghost player name.';
  }
  if (!BLUEPRINT_LIMITS.HEX_COLOR_REGEX.test(payload.carColor)) {
    return 'Invalid ghost car color.';
  }
  if (
    !payload.seed ||
    payload.seed.length > BLUEPRINT_LIMITS.SEED_MAX ||
    !BLUEPRINT_LIMITS.SEED_REGEX.test(payload.seed)
  ) {
    return 'Invalid ghost seed.';
  }
  if (
    !Number.isFinite(payload.timeMs) ||
    payload.timeMs <= 0 ||
    payload.timeMs > BLUEPRINT_LIMITS.TIME_MS_MAX
  ) {
    return 'Invalid ghost race time.';
  }
  if (
    !Array.isArray(payload.frames) ||
    payload.frames.length < 1 ||
    payload.frames.length > BLUEPRINT_LIMITS.GHOST_FRAMES_MAX
  ) {
    return 'Invalid ghost frame count.';
  }
  if (!sanitizeGhostFrame(payload.frames[0])) {
    return 'Invalid ghost frame payload.';
  }
  if (payload.isPublic !== true) {
    return 'Leaderboard ghosts must be public.';
  }
  return null;
}

export function validateRaceGhostInputsPayload(
  payload: RaceGhostInputsWritePayload
): string | null {
  if (
    !payload.runId ||
    payload.runId.length > BLUEPRINT_LIMITS.UID_MAX ||
    !BLUEPRINT_LIMITS.ID_REGEX.test(payload.runId)
  ) {
    return 'Invalid ghost inputs run ID.';
  }
  if (
    !payload.playerUid ||
    payload.playerUid.length > BLUEPRINT_LIMITS.UID_MAX ||
    !BLUEPRINT_LIMITS.ID_REGEX.test(payload.playerUid)
  ) {
    return 'Invalid ghost inputs player ID.';
  }
  if (
    !payload.seed ||
    payload.seed.length > BLUEPRINT_LIMITS.SEED_MAX ||
    !BLUEPRINT_LIMITS.SEED_REGEX.test(payload.seed)
  ) {
    return 'Invalid ghost inputs seed.';
  }
  if (
    !Array.isArray(payload.keyMasks) ||
    payload.keyMasks.length < 1 ||
    payload.keyMasks.length > BLUEPRINT_LIMITS.GHOST_FRAMES_MAX
  ) {
    return 'Invalid ghost inputs length.';
  }
  for (const mask of payload.keyMasks) {
    if (
      typeof mask !== 'number' ||
      !Number.isInteger(mask) ||
      mask < 0 ||
      mask > 31
    ) {
      return 'Invalid ghost input key mask.';
    }
  }
  if (payload.isPublic !== true) {
    return 'Leaderboard ghost inputs must be public.';
  }
  return null;
}

/**
 * Selects the fastest leaderboard runs with recorded ghosts for a track seed,
 * prioritizing a pinned target run and distinct other players.
 */
export function selectLeaderboardGhostEntries(
  entries: LeaderboardEntry[],
  seed: string,
  currentUserUid: string | null,
  options?: {
    pinnedRunId?: string | null;
    maxGhosts?: number;
    includeOwnFallback?: boolean;
  }
): LeaderboardEntry[] {
  const maxGhosts = Math.max(1, options?.maxGhosts ?? 4);
  const pinnedRunId = options?.pinnedRunId ?? null;
  const includeOwnFallback = Boolean(options?.includeOwnFallback);
  const scoped = filterAndSortLeaderboard(entries, { seedFilter: seed }).filter(
    (entry) => entry.hasGhost === true
  );
  if (scoped.length === 0) return [];

  const selected: LeaderboardEntry[] = [];
  const seenPlayers = new Set<string>();
  const seenRunIds = new Set<string>();

  if (pinnedRunId) {
    const pinned = scoped.find((e) => e.id === pinnedRunId);
    if (pinned) {
      selected.push(pinned);
      seenRunIds.add(pinned.id);
      seenPlayers.add(pinned.playerUid);
    }
  }

  // Fill remaining slots with fastest runs from other players on the leaderboard
  for (const entry of scoped) {
    if (selected.length >= maxGhosts) break;
    if (seenRunIds.has(entry.id)) continue;
    if (currentUserUid && entry.playerUid === currentUserUid) continue;
    if (seenPlayers.has(entry.playerUid)) continue;
    selected.push(entry);
    seenRunIds.add(entry.id);
    seenPlayers.add(entry.playerUid);
  }

  // Optional fallback when no local PB exists and no other players have recorded ghosts yet
  if (includeOwnFallback && selected.length === 0 && currentUserUid) {
    const ownBest = scoped.find((e) => e.playerUid === currentUserUid);
    if (ownBest) {
      selected.push(ownBest);
    }
  }

  return selected;
}

export function mergeGhostRecordings(
  remoteGhosts: GhostRecording[],
  localGhost: GhostRecording | null,
  pinnedRunId?: string | null,
  maxGhosts: number = 6
): GhostRecording[] {
  const merged: GhostRecording[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (ghost: GhostRecording) => {
    if (merged.length >= maxGhosts) return;
    if (!ghost.frames || ghost.frames.length === 0) return;
    const key = ghost.id
      ? `id:${ghost.id}`
      : `local:${ghost.seed}:${ghost.timeMs}:${ghost.createdAt}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    merged.push(ghost);
  };

  if (pinnedRunId) {
    const pinned = remoteGhosts.find((g) => g.id === pinnedRunId);
    if (pinned) pushUnique(pinned);
  }

  for (const g of remoteGhosts) {
    pushUnique(g);
  }

  if (localGhost) {
    pushUnique(localGhost);
  }

  return merged;
}

export function getGhostListSignature(ghosts: GhostRecording[]): string {
  return ghosts
    .map(
      (g) =>
        `${g.id ?? 'local'}:${g.seed}:${g.timeMs}:${g.label ?? ''}:${g.carColor}:${g.frames.length}`
    )
    .join('|');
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

/**
 * Computes the effective Personal Best (ms) for a track seed.
 * When signed in and leaderboard data has synced from Firestore, the cloud
 * leaderboard entries are authoritative for posted runs so deleting a PB run
 * on the leaderboard immediately updates PB (even for runs deleted elsewhere or
 * before remoteRunId tracking existed).
 */
export function computeEffectivePersonalBestMs(params: {
  seed: string;
  userUid: string | null;
  leaderboardEntries: LeaderboardEntry[];
  leaderboardSynced: boolean;
  localRecords: RaceRecord[];
  isBanned?: boolean;
  pendingRun?: { seed: string; timeMs: number } | null;
}): number | null {
  const candidates: number[] = [];

  if (params.userUid && params.leaderboardSynced && !params.isBanned) {
    for (const entry of params.leaderboardEntries) {
      if (entry.playerUid === params.userUid && entry.seed === params.seed) {
        candidates.push(entry.timeMs);
      }
    }
    if (params.pendingRun && params.pendingRun.seed === params.seed) {
      candidates.push(params.pendingRun.timeMs);
    }
    for (const r of params.localRecords) {
      if (r.seed === params.seed && r.syncStatus === 'failed') {
        candidates.push(r.timeMs);
      }
    }
  } else {
    for (const r of params.localRecords) {
      if (r.seed === params.seed) {
        candidates.push(r.timeMs);
      }
    }
  }

  if (candidates.length === 0) return null;
  return Math.min(...candidates);
}

/**
 * Verifies whether a locally cached PB ghost still corresponds to an active
 * cloud run (or is an explicitly imported rival ghost) when signed in.
 */
export function isLocalPbGhostValid(params: {
  seed: string;
  localPbGhost: GhostRecording | null;
  isImportedGhost: boolean;
  userUid: string | null;
  leaderboardEntries: LeaderboardEntry[];
  leaderboardSynced: boolean;
  isBanned?: boolean;
  pendingRun?: { seed: string; timeMs: number } | null;
}): boolean {
  const ghost = params.localPbGhost;
  if (!ghost) return false;
  if (params.isImportedGhost) return true;
  if (!params.userUid || !params.leaderboardSynced || params.isBanned) {
    return true;
  }
  if (
    params.pendingRun &&
    params.pendingRun.seed === params.seed &&
    Math.abs(Math.round(params.pendingRun.timeMs) - Math.round(ghost.timeMs)) <= 2
  ) {
    return true;
  }
  return params.leaderboardEntries.some(
    (e) =>
      e.playerUid === params.userUid &&
      e.seed === params.seed &&
      Math.abs(Math.round(e.timeMs) - Math.round(ghost.timeMs)) <= 2
  );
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

