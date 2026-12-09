import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  ELO_CONSTANTS,
  calculateLeaderboardEloUpdate,
  clampAdminElo,
  sanitizeBanReason,
  validatePlayerStatsPayload,
  type EloUpdateResult,
  type PlayerStatsRecord,
} from './elo';
import {
  formatFirebaseAuthError,
  prepareGhostFramesForFirestore,
  sanitizeDisplayName,
  sanitizeHexColor,
  sanitizeSeedForFirestore,
  selectLeaderboardGhostEntries,
  splitGhostFramesAndInputMasks,
  validateRaceGhostInputsPayload,
  validateRaceGhostPayload,
  validateRaceTimePayload,
  validateUserProfilePayload,
  type LeaderboardEntry,
  type RaceGhostInputsWritePayload,
  type UserProfile,
} from './leaderboard';
import type { BiomeType, GhostFrame, GhostRecording, MapMode } from './types';

export { formatFirebaseAuthError };

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function subscribeAuth(cb: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, cb);
}

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

function toMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

const inFlightProfileLoads = new Map<string, Promise<UserProfile>>();

export function ensureAndLoadUserProfile(
  user: User,
  defaultCarColor: string
): Promise<UserProfile> {
  const existing = inFlightProfileLoads.get(user.uid);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<UserProfile> => {
    const path = `users/${user.uid}`;
    const ref = doc(db, 'users', user.uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data() as DocumentData;
        return {
          uid: String(data.uid ?? user.uid),
          displayName: sanitizeDisplayName(data.displayName),
          carColor: sanitizeHexColor(data.carColor),
          createdAtMs: toMs(data.createdAt),
          updatedAtMs: toMs(data.updatedAt),
        };
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    const displayName = sanitizeDisplayName(
      user.displayName || user.email?.split('@')[0] || 'Driver'
    );
    const carColor = sanitizeHexColor(defaultCarColor);
    const validationErr = validateUserProfilePayload({
      uid: user.uid,
      displayName,
      carColor,
    });
    if (validationErr) {
      throw new Error(validationErr);
    }

    try {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        carColor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        uid: user.uid,
        displayName,
        carColor,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  })().finally(() => {
    inFlightProfileLoads.delete(user.uid);
  });

  inFlightProfileLoads.set(user.uid, task);
  return task;
}

export async function updateUserProfile(
  uid: string,
  updates: { displayName: string; carColor: string }
): Promise<UserProfile> {
  const displayName = sanitizeDisplayName(updates.displayName);
  const carColor = sanitizeHexColor(updates.carColor);
  const validationErr = validateUserProfilePayload({
    uid,
    displayName,
    carColor,
  });
  if (validationErr) {
    throw new Error(validationErr);
  }

  // Wait for any in-flight initial profile creation before reading/updating
  const pending = inFlightProfileLoads.get(uid);
  if (pending) {
    await pending.catch(() => undefined);
  }

  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  let exists = false;
  let existingCreatedAtMs = Date.now();
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      exists = true;
      existingCreatedAtMs = toMs(snap.data().createdAt);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!exists) {
    try {
      await setDoc(ref, {
        uid,
        displayName,
        carColor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        uid,
        displayName,
        carColor,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  try {
    await updateDoc(ref, {
      displayName,
      carColor,
      updatedAt: serverTimestamp(),
    });
    void syncPlayerStatsIdentity(uid, { displayName, carColor }).catch(() => {
      // Non-fatal if playerStats doc hasn't been initialized yet or user is banned
    });
    return {
      uid,
      displayName,
      carColor,
      createdAtMs: existingCreatedAtMs,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitRaceTime(params: {
  user: User;
  profile: UserProfile | null;
  seed: string;
  mode: MapMode;
  biome: BiomeType;
  timeMs: number;
  maxSpeed: number;
  maxBackwardSpeed: number;
  usedFrenzy: boolean;
  carColor: string;
  ghostFrames?: GhostFrame[];
}): Promise<string> {
  const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `raceTimes/${runId}`;

  const playerName = sanitizeDisplayName(
    params.profile?.displayName ||
      params.user.displayName ||
      params.user.email?.split('@')[0]
  );
  const carColor = sanitizeHexColor(params.carColor || params.profile?.carColor);
  const seed = sanitizeSeedForFirestore(params.seed);
  const timeMs = Math.round(params.timeMs);

  const preparedFrames =
    params.ghostFrames && params.ghostFrames.length > 0
      ? prepareGhostFramesForFirestore(params.ghostFrames)
      : [];
  const hasGhost = preparedFrames.length > 0;
  const { poseFrames, keyMasks } = hasGhost
    ? splitGhostFramesAndInputMasks(preparedFrames)
    : { poseFrames: [], keyMasks: null };

  const payload = {
    playerUid: params.user.uid,
    playerName,
    carColor,
    seed,
    mode: params.mode,
    biome: params.biome,
    timeMs,
    maxSpeed: Math.max(0, Math.round(params.maxSpeed * 10) / 10),
    maxBackwardSpeed: Math.max(
      0,
      Math.round(params.maxBackwardSpeed * 10) / 10
    ),
    usedFrenzy: Boolean(params.usedFrenzy),
    isPublic: true as const,
    hasGhost,
  };

  const validationErr = validateRaceTimePayload(payload);
  if (validationErr) {
    throw new Error(validationErr);
  }

  let ghostPayload: {
    runId: string;
    playerUid: string;
    playerName: string;
    carColor: string;
    seed: string;
    timeMs: number;
    frames: GhostFrame[];
    isPublic: true;
  } | null = null;

  let ghostInputsPayload: RaceGhostInputsWritePayload | null = null;

  if (hasGhost) {
    ghostPayload = {
      runId,
      playerUid: params.user.uid,
      playerName,
      carColor,
      seed,
      timeMs,
      frames: poseFrames,
      isPublic: true as const,
    };
    const ghostValidationErr = validateRaceGhostPayload(ghostPayload);
    if (ghostValidationErr) {
      throw new Error(ghostValidationErr);
    }

    if (keyMasks && keyMasks.length === poseFrames.length) {
      ghostInputsPayload = {
        runId,
        playerUid: params.user.uid,
        seed,
        keyMasks,
        isPublic: true as const,
      };
      const inputsErr = validateRaceGhostInputsPayload(ghostInputsPayload);
      if (inputsErr) {
        throw new Error(inputsErr);
      }
    }
  }

  try {
    const batch = writeBatch(db);
    const ts = serverTimestamp();
    batch.set(doc(db, 'raceTimes', runId), {
      ...payload,
      createdAt: ts,
    });
    if (ghostPayload) {
      batch.set(doc(db, 'raceGhosts', runId), {
        ...ghostPayload,
        createdAt: ts,
      });
    }
    if (ghostInputsPayload) {
      batch.set(doc(db, 'raceGhostInputs', runId), {
        ...ghostInputsPayload,
        createdAt: ts,
      });
    }
    await batch.commit();
    return runId;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      ghostPayload ? `${path} + raceGhosts/${runId}` : path
    );
  }
}

function mapLeaderboardDoc(id: string, data: DocumentData): LeaderboardEntry {
  return {
    id,
    playerUid: String(data.playerUid ?? ''),
    playerName: sanitizeDisplayName(data.playerName),
    carColor: sanitizeHexColor(data.carColor),
    seed: String(data.seed ?? ''),
    mode: (data.mode as MapMode) ?? 'seeded',
    biome: (data.biome as BiomeType) ?? 'canyon',
    timeMs: Number(data.timeMs ?? 0),
    maxSpeed: Number(data.maxSpeed ?? 0),
    maxBackwardSpeed: Number(data.maxBackwardSpeed ?? 0),
    usedFrenzy: Boolean(data.usedFrenzy),
    isPublic: Boolean(data.isPublic),
    hasGhost: Boolean(data.hasGhost),
    createdAtMs: toMs(data.createdAt),
  };
}

const ghostPoseCache = new Map<string, GhostRecording | null>();
const ghostInputsCache = new Map<string, number[] | null>();
const legacyGhostKeysCache = new Map<string, number[] | null>();

async function fetchGhostPoseRecording(
  runId: string
): Promise<GhostRecording | null> {
  if (ghostPoseCache.has(runId)) {
    return ghostPoseCache.get(runId) ?? null;
  }
  const path = `raceGhosts/${runId}`;
  try {
    const snap = await getDoc(doc(db, 'raceGhosts', runId));
    if (!snap.exists()) {
      ghostPoseCache.set(runId, null);
      legacyGhostKeysCache.set(runId, null);
      return null;
    }
    const data = snap.data() as DocumentData;
    const rawFrames = Array.isArray(data.frames) ? data.frames : [];
    let hasLegacyKeys = false;
    const legacyMasks: number[] = [];
    const frames: GhostFrame[] = rawFrames.map((f: DocumentData) => {
      const frame: GhostFrame = {
        t: Number(f.t ?? 0),
        x: Number(f.x ?? 0),
        y: Number(f.y ?? 0),
        z: Number(f.z ?? 0),
        yaw: Number(f.yaw ?? 0),
        pitch: Number(f.pitch ?? 0),
        roll: Number(f.roll ?? 0),
        steerAngle: Number(f.steerAngle ?? 0),
        frenzyMode: Boolean(f.frenzyMode),
      };
      if (
        typeof f.keys === 'number' &&
        Number.isInteger(f.keys) &&
        f.keys >= 0 &&
        f.keys <= 31
      ) {
        hasLegacyKeys = true;
        legacyMasks.push(f.keys);
      } else {
        legacyMasks.push(0);
      }
      return frame;
    });
    if (frames.length === 0) {
      ghostPoseCache.set(runId, null);
      legacyGhostKeysCache.set(runId, null);
      return null;
    }
    const recording: GhostRecording = {
      id: runId,
      seed: String(data.seed ?? ''),
      timeMs: Number(data.timeMs ?? 0),
      carColor: sanitizeHexColor(data.carColor),
      createdAt: new Date(toMs(data.createdAt)).toISOString(),
      label: sanitizeDisplayName(data.playerName),
      frames,
    };
    ghostPoseCache.set(runId, recording);
    legacyGhostKeysCache.set(runId, hasLegacyKeys ? legacyMasks : null);
    return recording;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

async function fetchGhostInputMasks(runId: string): Promise<number[] | null> {
  if (ghostInputsCache.has(runId)) {
    return ghostInputsCache.get(runId) ?? null;
  }
  try {
    const snap = await getDoc(doc(db, 'raceGhostInputs', runId));
    if (!snap.exists()) {
      ghostInputsCache.set(runId, null);
      return null;
    }
    const data = snap.data() as DocumentData;
    const raw = Array.isArray(data.keyMasks) ? data.keyMasks : [];
    const masks: number[] = [];
    for (const v of raw) {
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 31) {
        masks.push(v);
      } else {
        masks.push(0);
      }
    }
    const result = masks.length > 0 ? masks : null;
    ghostInputsCache.set(runId, result);
    return result;
  } catch {
    // Non-fatal fallback: older runs without a separate input doc infer inputs cleanly
    return null;
  }
}

export async function fetchLeaderboardGhost(
  runId: string,
  options?: { includeInputs?: boolean }
): Promise<GhostRecording | null> {
  const includeInputs = Boolean(options?.includeInputs);
  if (!includeInputs) {
    return fetchGhostPoseRecording(runId);
  }

  const [poseRecording, separatedMasks] = await Promise.all([
    fetchGhostPoseRecording(runId),
    fetchGhostInputMasks(runId),
  ]);
  if (!poseRecording) return null;

  const masks = separatedMasks ?? legacyGhostKeysCache.get(runId) ?? null;
  if (!masks || masks.length === 0) {
    return poseRecording;
  }

  return {
    ...poseRecording,
    frames: poseRecording.frames.map((frame, idx) => {
      const mask = idx < masks.length ? masks[idx] : undefined;
      return mask !== undefined ? { ...frame, keys: mask } : frame;
    }),
  };
}

export async function fetchTrackLeaderboardGhosts(
  entries: LeaderboardEntry[],
  seed: string,
  currentUserUid: string | null,
  options?: {
    pinnedRunId?: string | null;
    maxGhosts?: number;
    includeOwnFallback?: boolean;
  }
): Promise<GhostRecording[]> {
  const targets = selectLeaderboardGhostEntries(
    entries,
    seed,
    currentUserUid,
    options
  );
  if (targets.length === 0) return [];

  const results = await Promise.all(
    targets.map(async (entry): Promise<GhostRecording | null> => {
      try {
        const ghost = await fetchLeaderboardGhost(entry.id);
        if (!ghost) return null;
        return {
          ...ghost,
          id: entry.id,
          label: entry.playerName,
          carColor: entry.carColor,
          timeMs: entry.timeMs,
        };
      } catch {
        return null;
      }
    })
  );

  return results.filter((g): g is GhostRecording => g !== null);
}

export function subscribeLeaderboard(
  onData: (entries: LeaderboardEntry[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'raceTimes';
  const q = query(
    collection(db, 'raceTimes'),
    where('isPublic', '==', true),
    limit(500)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const entries = snapshot.docs.map((d) =>
        mapLeaderboardDoc(d.id, d.data())
      );
      onData(entries);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchLeaderboardOnce(): Promise<LeaderboardEntry[]> {
  const path = 'raceTimes';
  const q = query(
    collection(db, 'raceTimes'),
    where('isPublic', '==', true),
    limit(500)
  );
  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapLeaderboardDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function mapPlayerStatsDoc(
  uid: string,
  data: DocumentData
): PlayerStatsRecord {
  const rawBanReason =
    typeof data.banReason === 'string'
      ? sanitizeBanReason(data.banReason)
      : undefined;
  return {
    uid: String(data.uid ?? uid),
    displayName: sanitizeDisplayName(data.displayName),
    carColor: sanitizeHexColor(data.carColor),
    elo: Number.isFinite(Number(data.elo))
      ? Number(data.elo)
      : ELO_CONSTANTS.DEFAULT_ELO,
    racesCompleted: Math.max(0, Math.round(Number(data.racesCompleted ?? 0))),
    isBanned: Boolean(data.isBanned),
    banReason: rawBanReason,
    isPublic: Boolean(data.isPublic ?? true),
    createdAtMs: toMs(data.createdAt),
    updatedAtMs: toMs(data.updatedAt),
  };
}

export async function checkHasAdminDoc(uid: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

const inFlightStatsLoads = new Map<string, Promise<PlayerStatsRecord>>();

export function ensureAndLoadPlayerStats(
  user: User,
  displayNameInput: string,
  carColorInput: string
): Promise<PlayerStatsRecord> {
  const existing = inFlightStatsLoads.get(user.uid);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<PlayerStatsRecord> => {
    const path = `playerStats/${user.uid}`;
    const ref = doc(db, 'playerStats', user.uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        return mapPlayerStatsDoc(user.uid, snap.data());
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    const displayName = sanitizeDisplayName(
      displayNameInput || user.displayName || user.email?.split('@')[0] || 'Driver'
    );
    const carColor = sanitizeHexColor(carColorInput);
    const validationErr = validatePlayerStatsPayload({
      uid: user.uid,
      displayName,
      carColor,
      elo: ELO_CONSTANTS.DEFAULT_ELO,
      racesCompleted: 0,
      isBanned: false,
      isPublic: true,
    });
    if (validationErr) {
      throw new Error(validationErr);
    }

    try {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        carColor,
        elo: ELO_CONSTANTS.DEFAULT_ELO,
        racesCompleted: 0,
        isBanned: false,
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        uid: user.uid,
        displayName,
        carColor,
        elo: ELO_CONSTANTS.DEFAULT_ELO,
        racesCompleted: 0,
        isBanned: false,
        isPublic: true,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  })().finally(() => {
    inFlightStatsLoads.delete(user.uid);
  });

  inFlightStatsLoads.set(user.uid, task);
  return task;
}

export async function syncPlayerStatsIdentity(
  uid: string,
  updates: { displayName: string; carColor: string }
): Promise<void> {
  const displayName = sanitizeDisplayName(updates.displayName);
  const carColor = sanitizeHexColor(updates.carColor);
  const path = `playerStats/${uid}`;
  const ref = doc(db, 'playerStats', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const current = mapPlayerStatsDoc(uid, snap.data());
    if (current.isBanned) return;
    if (
      current.displayName === displayName &&
      current.carColor === carColor
    ) {
      return;
    }
    const validationErr = validatePlayerStatsPayload({
      uid,
      displayName,
      carColor,
      elo: current.elo,
      racesCompleted: current.racesCompleted,
      isBanned: current.isBanned,
      banReason: current.banReason,
      isPublic: true,
    });
    if (validationErr) return;

    await updateDoc(ref, {
      displayName,
      carColor,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchPlayerStatsOnce(): Promise<PlayerStatsRecord[]> {
  const path = 'playerStats';
  const q = query(
    collection(db, 'playerStats'),
    where('isPublic', '==', true),
    limit(500)
  );
  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapPlayerStatsDoc(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribePlayerStats(
  onData: (stats: PlayerStatsRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'playerStats';
  const q = query(
    collection(db, 'playerStats'),
    where('isPublic', '==', true),
    limit(500)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => mapPlayerStatsDoc(d.id, d.data())));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updateOwnEloAfterRace(params: {
  user: User;
  profile: UserProfile | null;
  carColor: string;
  seed: string;
  timeMs: number;
  leaderboardEntries: LeaderboardEntry[];
  playerStatsList: PlayerStatsRecord[];
}): Promise<EloUpdateResult> {
  const displayName = sanitizeDisplayName(
    params.profile?.displayName ||
      params.user.displayName ||
      params.user.email?.split('@')[0]
  );
  const carColor = sanitizeHexColor(
    params.carColor || params.profile?.carColor
  );

  const currentStats = await ensureAndLoadPlayerStats(
    params.user,
    displayName,
    carColor
  );
  if (currentStats.isBanned) {
    throw new Error(
      currentStats.banReason
        ? `Your account is banned from ranked submissions: ${currentStats.banReason}`
        : 'Your account is banned from ranked submissions.'
    );
  }

  const statsMap = new Map<string, PlayerStatsRecord>();
  for (const s of params.playerStatsList) {
    statsMap.set(s.uid, s);
  }
  statsMap.set(currentStats.uid, currentStats);

  const eloUpdate = calculateLeaderboardEloUpdate({
    currentElo: currentStats.elo,
    playerUid: params.user.uid,
    seed: sanitizeSeedForFirestore(params.seed),
    newTimeMs: Math.round(params.timeMs),
    leaderboardEntries: params.leaderboardEntries,
    playerStatsMap: statsMap,
  });

  const nextRaces = Math.min(
    ELO_CONSTANTS.RACES_COMPLETED_MAX,
    currentStats.racesCompleted + 1
  );

  const validationErr = validatePlayerStatsPayload({
    uid: params.user.uid,
    displayName,
    carColor,
    elo: eloUpdate.nextElo,
    racesCompleted: nextRaces,
    isBanned: false,
    banReason: currentStats.banReason,
    isPublic: true,
  });
  if (validationErr) {
    throw new Error(validationErr);
  }

  const path = `playerStats/${params.user.uid}`;
  try {
    await updateDoc(doc(db, 'playerStats', params.user.uid), {
      displayName,
      carColor,
      elo: eloUpdate.nextElo,
      racesCompleted: nextRaces,
      updatedAt: serverTimestamp(),
    });
    return eloUpdate;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteRun(runId: string): Promise<void> {
  const path = `raceTimes/${runId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'raceTimes', runId));
    batch.delete(doc(db, 'raceGhosts', runId));
    batch.delete(doc(db, 'raceGhostInputs', runId));
    await batch.commit();
    ghostPoseCache.delete(runId);
    ghostInputsCache.delete(runId);
    legacyGhostKeysCache.delete(runId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adminDeleteRunsForPlayer(
  runIds: string[]
): Promise<number> {
  if (runIds.length === 0) return 0;
  let deleted = 0;
  const chunkSize = 150; // 3 deletes per run = 450 ops <= 500 batch limit
  for (let i = 0; i < runIds.length; i += chunkSize) {
    const chunk = runIds.slice(i, i + chunkSize);
    try {
      const batch = writeBatch(db);
      for (const runId of chunk) {
        batch.delete(doc(db, 'raceTimes', runId));
        batch.delete(doc(db, 'raceGhosts', runId));
        batch.delete(doc(db, 'raceGhostInputs', runId));
        ghostPoseCache.delete(runId);
        ghostInputsCache.delete(runId);
        legacyGhostKeysCache.delete(runId);
      }
      await batch.commit();
      deleted += chunk.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'raceTimes');
    }
  }
  return deleted;
}

export async function adminSetPlayerBan(params: {
  targetUid: string;
  fallbackName: string;
  fallbackCarColor: string;
  isBanned: boolean;
  banReason?: string;
}): Promise<void> {
  const path = `playerStats/${params.targetUid}`;
  const ref = doc(db, 'playerStats', params.targetUid);
  const cleanReason = params.isBanned
    ? sanitizeBanReason(params.banReason)
    : '';

  let snapData: DocumentData | null = null;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) snapData = snap.data();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!snapData) {
    const displayName = sanitizeDisplayName(params.fallbackName);
    const carColor = sanitizeHexColor(params.fallbackCarColor);
    const validationErr = validatePlayerStatsPayload({
      uid: params.targetUid,
      displayName,
      carColor,
      elo: ELO_CONSTANTS.DEFAULT_ELO,
      racesCompleted: 0,
      isBanned: params.isBanned,
      banReason: cleanReason,
      isPublic: true,
    });
    if (validationErr) throw new Error(validationErr);

    try {
      await setDoc(ref, {
        uid: params.targetUid,
        displayName,
        carColor,
        elo: ELO_CONSTANTS.DEFAULT_ELO,
        racesCompleted: 0,
        isBanned: params.isBanned,
        banReason: cleanReason,
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const current = mapPlayerStatsDoc(params.targetUid, snapData);
  const validationErr = validatePlayerStatsPayload({
    uid: params.targetUid,
    displayName: current.displayName,
    carColor: current.carColor,
    elo: current.elo,
    racesCompleted: current.racesCompleted,
    isBanned: params.isBanned,
    banReason: cleanReason,
    isPublic: true,
  });
  if (validationErr) throw new Error(validationErr);

  try {
    await updateDoc(ref, {
      isBanned: params.isBanned,
      banReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminSetPlayerElo(params: {
  targetUid: string;
  fallbackName: string;
  fallbackCarColor: string;
  elo: number;
}): Promise<number> {
  const nextElo = clampAdminElo(params.elo);
  const path = `playerStats/${params.targetUid}`;
  const ref = doc(db, 'playerStats', params.targetUid);

  let snapData: DocumentData | null = null;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) snapData = snap.data();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!snapData) {
    const displayName = sanitizeDisplayName(params.fallbackName);
    const carColor = sanitizeHexColor(params.fallbackCarColor);
    const validationErr = validatePlayerStatsPayload({
      uid: params.targetUid,
      displayName,
      carColor,
      elo: nextElo,
      racesCompleted: 0,
      isBanned: false,
      isPublic: true,
    });
    if (validationErr) throw new Error(validationErr);

    try {
      await setDoc(ref, {
        uid: params.targetUid,
        displayName,
        carColor,
        elo: nextElo,
        racesCompleted: 0,
        isBanned: false,
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return nextElo;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const current = mapPlayerStatsDoc(params.targetUid, snapData);
  const validationErr = validatePlayerStatsPayload({
    uid: params.targetUid,
    displayName: current.displayName,
    carColor: current.carColor,
    elo: nextElo,
    racesCompleted: current.racesCompleted,
    isBanned: current.isBanned,
    banReason: current.banReason,
    isPublic: true,
  });
  if (validationErr) throw new Error(validationErr);

  try {
    await updateDoc(ref, {
      elo: nextElo,
      updatedAt: serverTimestamp(),
    });
    return nextElo;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
