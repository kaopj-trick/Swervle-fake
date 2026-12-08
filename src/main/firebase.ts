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
  formatFirebaseAuthError,
  prepareGhostFramesForFirestore,
  sanitizeDisplayName,
  sanitizeHexColor,
  sanitizeSeedForFirestore,
  selectLeaderboardGhostEntries,
  validateRaceGhostPayload,
  validateRaceTimePayload,
  validateUserProfilePayload,
  type LeaderboardEntry,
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

  if (hasGhost) {
    ghostPayload = {
      runId,
      playerUid: params.user.uid,
      playerName,
      carColor,
      seed,
      timeMs,
      frames: preparedFrames,
      isPublic: true as const,
    };
    const ghostValidationErr = validateRaceGhostPayload(ghostPayload);
    if (ghostValidationErr) {
      throw new Error(ghostValidationErr);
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

const ghostCache = new Map<string, GhostRecording | null>();

export async function fetchLeaderboardGhost(
  runId: string
): Promise<GhostRecording | null> {
  if (ghostCache.has(runId)) {
    return ghostCache.get(runId) ?? null;
  }
  const path = `raceGhosts/${runId}`;
  try {
    const snap = await getDoc(doc(db, 'raceGhosts', runId));
    if (!snap.exists()) {
      ghostCache.set(runId, null);
      return null;
    }
    const data = snap.data() as DocumentData;
    const rawFrames = Array.isArray(data.frames) ? data.frames : [];
    const frames: GhostFrame[] = rawFrames.map((f: DocumentData) => ({
      t: Number(f.t ?? 0),
      x: Number(f.x ?? 0),
      y: Number(f.y ?? 0),
      z: Number(f.z ?? 0),
      yaw: Number(f.yaw ?? 0),
      pitch: Number(f.pitch ?? 0),
      roll: Number(f.roll ?? 0),
      steerAngle: Number(f.steerAngle ?? 0),
      frenzyMode: Boolean(f.frenzyMode),
    }));
    if (frames.length === 0) {
      ghostCache.set(runId, null);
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
    ghostCache.set(runId, recording);
    return recording;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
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
