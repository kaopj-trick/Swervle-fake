import type {
  GameSettings,
  GarageConfig,
  GhostRecording,
  RaceRecord,
} from './types';

const STORAGE_KEYS = {
  RECORDS: 'swerveline_records_v1',
  GARAGE: 'swerveline_garage_v1',
  SETTINGS: 'swerveline_settings_v1',
  IMPORTED_GHOSTS: 'swerveline_imported_ghosts_v1',
} as const;

export const DEFAULT_GARAGE: GarageConfig = {
  bodyColor: '#EF4444', // Racing Crimson
  accentColor: '#F8FAFC',
  rimColor: '#CBD5E1',
  spoiler: 'gt',
};

export const DEFAULT_SETTINGS: GameSettings = {
  defaultCamera: 'chase',
  showGhost: true,
  soundEnabled: true,
  soundVolume: 0.65,
  touchControls: 'auto',
  speedUnit: 'u',
};

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadGarageConfig(): GarageConfig {
  if (typeof window === 'undefined') return DEFAULT_GARAGE;
  return {
    ...DEFAULT_GARAGE,
    ...safeParse<Partial<GarageConfig>>(
      window.localStorage.getItem(STORAGE_KEYS.GARAGE),
      {}
    ),
  };
}

export function saveGarageConfig(cfg: GarageConfig): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_KEYS.GARAGE, JSON.stringify(cfg));
}

export function loadSettings(): GameSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    ...safeParse<Partial<GameSettings>>(
      window.localStorage.getItem(STORAGE_KEYS.SETTINGS),
      {}
    ),
  };
}

export function saveSettings(settings: GameSettings): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
}

export function loadRaceRecords(): RaceRecord[] {
  if (typeof window === 'undefined') return [];
  const list = safeParse<RaceRecord[]>(
    window.localStorage.getItem(STORAGE_KEYS.RECORDS),
    []
  );
  return Array.isArray(list) ? list : [];
}

function persistRaceRecords(updated: RaceRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEYS.RECORDS, JSON.stringify(updated));
  } catch {
    // If quota tight, strip oldest ghosts
    const compact = updated.map((r, idx) =>
      idx > 6 ? { ...r, ghost: undefined } : r
    );
    window.localStorage.setItem(STORAGE_KEYS.RECORDS, JSON.stringify(compact));
  }
}

export function saveRaceRecord(record: RaceRecord): RaceRecord[] {
  const existing = loadRaceRecords();
  // Keep full ghost only for personal best per seed (and up to 40 total history entries)
  const bestForSeed = existing
    .filter((r) => r.seed === record.seed)
    .sort((a, b) => a.timeMs - b.timeMs)[0];

  const isNewBest = !bestForSeed || record.timeMs < bestForSeed.timeMs;

  const trimmedExisting = existing.map((r) => {
    if (r.seed === record.seed && isNewBest && r.ghost) {
      const { ghost: _omit, ...rest } = r;
      return rest;
    }
    return r;
  });

  const storedRecord: RaceRecord = isNewBest
    ? record
    : { ...record, ghost: undefined };

  const updated = [storedRecord, ...trimmedExisting].slice(0, 40);
  persistRaceRecords(updated);
  return updated;
}

export function markRaceRecordSyncStatus(
  localId: string,
  syncStatus: 'local' | 'posted' | 'failed',
  remoteRunId?: string
): RaceRecord[] {
  const existing = loadRaceRecords();
  const updated = existing.map((r) =>
    r.id === localId
      ? {
          ...r,
          syncStatus,
          ...(remoteRunId ? { remoteRunId } : {}),
        }
      : r
  );
  persistRaceRecords(updated);
  return updated;
}

export function deleteRaceRecordById(recordId: string): RaceRecord[] {
  const existing = loadRaceRecords();
  const updated = existing.filter((r) => r.id !== recordId);
  persistRaceRecords(updated);
  return updated;
}

export function removeMatchingRaceRecords(
  records: RaceRecord[],
  targets: Array<{ runId?: string; seed?: string; timeMs?: number }>
): RaceRecord[] {
  if (targets.length === 0) return records;
  const runIdSet = new Set(
    targets.map((t) => t.runId).filter((id): id is string => Boolean(id))
  );

  // Track one-to-one matches by seed+timeMs when remoteRunId wasn't saved
  const remainingUnmatched = targets.filter(
    (t) =>
      (!t.runId || !records.some((r) => r.remoteRunId === t.runId)) &&
      t.seed !== undefined &&
      t.timeMs !== undefined
  );

  return records.filter((r) => {
    if (r.remoteRunId && runIdSet.has(r.remoteRunId)) {
      return false;
    }
    const idx = remainingUnmatched.findIndex(
      (t) =>
        t.seed === r.seed &&
        t.timeMs !== undefined &&
        Math.abs(Math.round(r.timeMs) - Math.round(t.timeMs)) <= 2
    );
    if (idx !== -1) {
      remainingUnmatched.splice(idx, 1);
      return false;
    }
    return true;
  });
}

export function deleteMatchingLocalRaceRecords(
  targets: Array<{ runId?: string; seed?: string; timeMs?: number }>
): RaceRecord[] {
  const existing = loadRaceRecords();
  const updated = removeMatchingRaceRecords(existing, targets);
  persistRaceRecords(updated);
  return updated;
}

export function clearRaceRecords(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(STORAGE_KEYS.RECORDS);
}

export function getPersonalBestForSeed(seed: string): RaceRecord | null {
  const records = loadRaceRecords().filter((r) => r.seed === seed);
  if (records.length === 0) return null;
  records.sort((a, b) => a.timeMs - b.timeMs);
  return records[0];
}

export function loadImportedGhosts(): Record<string, GhostRecording> {
  if (typeof window === 'undefined') return {};
  return safeParse<Record<string, GhostRecording>>(
    window.localStorage.getItem(STORAGE_KEYS.IMPORTED_GHOSTS),
    {}
  );
}

export function saveImportedGhost(ghost: GhostRecording): void {
  if (typeof window === 'undefined') return;
  const all = loadImportedGhosts();
  all[ghost.seed] = ghost;
  window.localStorage.setItem(STORAGE_KEYS.IMPORTED_GHOSTS, JSON.stringify(all));
}

export function validateGhostJson(raw: string): GhostRecording | null {
  try {
    const parsed = JSON.parse(raw) as Partial<GhostRecording>;
    if (
      typeof parsed.seed === 'string' &&
      typeof parsed.timeMs === 'number' &&
      Array.isArray(parsed.frames) &&
      parsed.frames.length > 0 &&
      typeof parsed.frames[0].x === 'number' &&
      typeof parsed.frames[0].t === 'number'
    ) {
      return {
        seed: parsed.seed,
        timeMs: parsed.timeMs,
        carColor: typeof parsed.carColor === 'string' ? parsed.carColor : '#06B6D4',
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
        ...(typeof parsed.label === 'string' && parsed.label.trim()
          ? { label: parsed.label.trim().slice(0, 32) }
          : {}),
        frames: parsed.frames,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function formatRaceTime(ms: number): string {
  const safe = Math.max(0, ms);
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const millis = Math.floor(safe % 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}
