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
  if (typeof window !== 'undefined') {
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
