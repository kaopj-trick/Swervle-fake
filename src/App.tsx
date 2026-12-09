import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { AccountModal } from './components/AccountModal';
import { AdminModal } from './components/AdminModal';
import { GarageModal } from './components/GarageModal';
import { LeaderboardModal } from './components/LeaderboardModal';
import { PastRacesModal } from './components/PastRacesModal';
import { PauseModal } from './components/PauseModal';
import { RaceHud } from './components/RaceHud';
import { ReplayHud } from './components/ReplayHud';
import { ResultsModal } from './components/ResultsModal';
import { SettingsModal } from './components/SettingsModal';
import { TitleMenu } from './components/TitleMenu';
import { TouchControls } from './components/TouchControls';
import { TrackPreviewModal } from './components/TrackPreviewModal';
import {
  isAdminUser,
  type EloLeaderboardRow,
  type EloUpdateResult,
  type PlayerStatsRecord,
} from './main/elo';
import {
  adminDeleteRun,
  adminDeleteRunsForPlayer,
  adminSetPlayerBan,
  adminSetPlayerElo,
  checkHasAdminDoc,
  ensureAndLoadPlayerStats,
  ensureAndLoadUserProfile,
  fetchLeaderboardGhost,
  fetchLeaderboardOnce,
  fetchPlayerStatsOnce,
  fetchTrackLeaderboardGhosts,
  signInWithGoogle,
  signOutAccount,
  submitRaceTime,
  subscribeAuth,
  subscribeLeaderboard,
  subscribePlayerStats,
  updateOwnEloAfterRace,
  updateUserProfile,
} from './main/firebase';
import {
  computeEffectivePersonalBestMs,
  filterAndSortLeaderboard,
  getGhostListSignature,
  isLocalPbGhostValid,
  mergeGhostRecordings,
  type LeaderboardEntry,
  type UserProfile,
} from './main/leaderboard';
import { generateRandomSeed, getDailySeed } from './main/prng';
import {
  SceneEngine,
  type HudTelemetry,
  type RaceFinishPayload,
  type ReplayTelemetry,
} from './main/SceneEngine';
import {
  clearRaceRecords,
  deleteMatchingLocalRaceRecords,
  deleteRaceRecordById,
  getPersonalBestForSeed,
  loadGarageConfig,
  loadImportedGhosts,
  loadRaceRecords,
  loadSettings,
  markRaceRecordSyncStatus,
  saveGarageConfig,
  saveImportedGhost,
  saveRaceRecord,
  saveSettings,
} from './main/storage';
import { generateTrack } from './main/trackGen';
import type {
  CameraMode,
  ControlInput,
  GameSettings,
  GameStateMode,
  GarageConfig,
  GhostRecording,
  MapMode,
  RaceRecord,
  TrackData,
} from './main/types';

type TitleSubModal =
  | null
  | { type: 'preview'; mode: MapMode }
  | { type: 'garage' }
  | { type: 'settings' }
  | { type: 'history' }
  | { type: 'leaderboard' }
  | { type: 'account' };

const CAMERA_CYCLE: CameraMode[] = ['chase', 'close', 'first-person'];

function getInitialTrack(): { track: TrackData; autostart: boolean } {
  if (typeof window === 'undefined') {
    return { track: generateTrack(getDailySeed(), 'daily'), autostart: false };
  }
  const params = new URLSearchParams(window.location.search);
  const urlSeed = params.get('seed')?.trim();
  const autostart = params.get('autostart') === '1';
  if (urlSeed) {
    return { track: generateTrack(urlSeed, 'seeded'), autostart };
  }
  return { track: generateTrack(getDailySeed(), 'daily'), autostart };
}

function getBestGhostCandidate(seed: string): {
  ghost: GhostRecording | null;
  isImported: boolean;
} {
  const imported = loadImportedGhosts()[seed];
  const pb = getPersonalBestForSeed(seed)?.ghost ?? null;
  if (imported && pb) {
    return imported.timeMs < pb.timeMs
      ? { ghost: imported, isImported: true }
      : { ghost: pb, isImported: false };
  }
  if (pb) return { ghost: pb, isImported: false };
  if (imported) return { ghost: imported, isImported: true };
  return { ghost: null, isImported: false };
}

export default function App() {
  const [{ track: initialTrack, autostart }] = useState(getInitialTrack);
  const [track, setTrack] = useState<TrackData>(initialTrack);
  const [gameState, setGameState] = useState<GameStateMode>(
    autostart ? 'playing' : 'title'
  );
  const [subModal, setSubModal] = useState<TitleSubModal>(null);
  const [garage, setGarage] = useState<GarageConfig>(() => loadGarageConfig());
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [records, setRecords] = useState<RaceRecord[]>(() => loadRaceRecords());
  const [cameraMode, setCameraMode] = useState<CameraMode>(
    () => loadSettings().defaultCamera
  );
  const [showGhost, setShowGhost] = useState<boolean>(
    () => loadSettings().showGhost
  );
  const [raceResult, setRaceResult] = useState<RaceFinishPayload | null>(null);
  const [previousBestOnFinish, setPreviousBestOnFinish] = useState<number | null>(
    null
  );
  const [checkpointBanner, setCheckpointBanner] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  // Firebase Auth, Account Profile, Elo & Leaderboard State
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [hasAdminDoc, setHasAdminDoc] = useState(false);
  const [playerStats, setPlayerStats] = useState<PlayerStatsRecord[]>([]);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [leaderboardEntries, setLeaderboardEntries] = useState<LeaderboardEntry[]>(
    []
  );
  const [leaderboardSynced, setLeaderboardSynced] = useState(false);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);
  const [pendingSubmission, setPendingSubmission] = useState<{
    seed: string;
    timeMs: number;
    runId?: string;
  } | null>(null);
  const [submissionStatus, setSubmissionStatus] = useState<
    'idle' | 'submitting' | 'submitted' | 'error'
  >('idle');
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [lastEloUpdate, setLastEloUpdate] = useState<EloUpdateResult | null>(
    null
  );
  const [showPostRaceLeaderboard, setShowPostRaceLeaderboard] = useState(false);
  const [pinnedGhostRunId, setPinnedGhostRunId] = useState<string | null>(null);
  const [trackGhosts, setTrackGhosts] = useState<GhostRecording[]>([]);
  const [replayGhost, setReplayGhost] = useState<GhostRecording | null>(null);
  const [replayTelemetry, setReplayTelemetry] =
    useState<ReplayTelemetry | null>(null);
  const [watchingRunId, setWatchingRunId] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<HudTelemetry>({
    elapsedMs: 0,
    speed: 0,
    backwardSpeed: 0,
    frenzyMode: false,
    surface: 'asphalt',
    onTrack: true,
    drifting: false,
    grounded: true,
    tippedOver: false,
    gear: 1,
    gearBoost: false,
    rpmNorm: 0,
    checkpointIndex: 0,
    totalCheckpoints: initialTrack.checkpoints.length,
    progress: 0,
    countdown: 3,
  });

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SceneEngine | null>(null);
  const trackRef = useRef<TrackData>(track);
  const gameStateRef = useRef<GameStateMode>(gameState);
  const subModalRef = useRef<TitleSubModal>(subModal);
  const showAdminModalRef = useRef<boolean>(showAdminModal);
  const cameraModeRef = useRef<CameraMode>(cameraMode);
  const showGhostRef = useRef<boolean>(showGhost);
  const userRef = useRef<User | null>(user);
  const profileRef = useRef<UserProfile | null>(profile);
  const playerStatsRef = useRef<PlayerStatsRecord[]>(playerStats);
  const leaderboardEntriesRef = useRef<LeaderboardEntry[]>(leaderboardEntries);
  const leaderboardSyncedRef = useRef<boolean>(leaderboardSynced);
  const pendingSubmissionRef = useRef<{
    seed: string;
    timeMs: number;
    runId?: string;
  } | null>(pendingSubmission);
  const recordsRef = useRef<RaceRecord[]>(records);
  const garageRef = useRef<GarageConfig>(garage);
  const bannerTimerRef = useRef<number>(0);
  const replayGhostRef = useRef<GhostRecording | null>(replayGhost);
  const replayTelemetryRef = useRef<ReplayTelemetry | null>(replayTelemetry);
  const replayReturnTargetRef = useRef<
    'title' | 'history' | 'leaderboard' | 'gameover' | 'gameover-leaderboard'
  >('title');

  trackRef.current = track;
  gameStateRef.current = gameState;
  subModalRef.current = subModal;
  showAdminModalRef.current = showAdminModal;
  cameraModeRef.current = cameraMode;
  showGhostRef.current = showGhost;
  userRef.current = user;
  profileRef.current = profile;
  playerStatsRef.current = playerStats;
  leaderboardEntriesRef.current = leaderboardEntries;
  leaderboardSyncedRef.current = leaderboardSynced;
  pendingSubmissionRef.current = pendingSubmission;
  recordsRef.current = records;
  garageRef.current = garage;
  replayGhostRef.current = replayGhost;
  replayTelemetryRef.current = replayTelemetry;

  const isAdmin = isAdminUser(user, hasAdminDoc);
  const myPlayerStats = user
    ? playerStats.find((s) => s.uid === user.uid) ?? null
    : null;
  const personalBestMs = useMemo(
    () =>
      computeEffectivePersonalBestMs({
        seed: track.seed,
        userUid: user?.uid ?? null,
        leaderboardEntries,
        leaderboardSynced,
        localRecords: records,
        isBanned: Boolean(myPlayerStats?.isBanned),
        pendingRun: pendingSubmission,
      }),
    [
      track.seed,
      user?.uid,
      leaderboardEntries,
      leaderboardSynced,
      records,
      myPlayerStats?.isBanned,
      pendingSubmission,
    ]
  );

  // Detect coarse pointer / touch capability
  useEffect(() => {
    const checkTouch = () => {
      const hasTouch =
        window.matchMedia?.('(pointer: coarse)').matches ||
        'ontouchstart' in window ||
        navigator.maxTouchPoints > 0;
      setIsTouchDevice(Boolean(hasTouch));
    };
    checkTouch();
    window.addEventListener('resize', checkTouch);
    return () => window.removeEventListener('resize', checkTouch);
  }, []);

  // Subscribe to Firebase Auth & load profile + Elo stats + admin check
  useEffect(() => {
    let active = true;
    const unsub = subscribeAuth((nextUser) => {
      if (!active) return;
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void ensureAndLoadUserProfile(nextUser, garageRef.current.bodyColor)
          .then((loaded) => {
            if (!active) return;
            setProfile(loaded);
            return ensureAndLoadPlayerStats(
              nextUser,
              loaded.displayName,
              loaded.carColor
            );
          })
          .catch((err) => {
            console.error('Failed loading user profile/stats:', err);
          });
        void checkHasAdminDoc(nextUser.uid).then((hasDoc) => {
          if (active) setHasAdminDoc(hasDoc);
        });
      } else {
        setProfile(null);
        setHasAdminDoc(false);
        setShowAdminModal(false);
        setPendingSubmission(null);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const refreshLeaderboard = useCallback(async () => {
    setLeaderboardLoading(true);
    setLeaderboardError(null);
    const statsPromise = fetchPlayerStatsOnce()
      .then((stats) => {
        if (stats.length > 0) {
          setPlayerStats(stats);
        }
      })
      .catch(() => undefined);
    try {
      const list = await fetchLeaderboardOnce();
      setLeaderboardEntries(list);
      setLeaderboardSynced(true);
      await statsPromise;
    } catch (err) {
      setLeaderboardError(
        err instanceof Error
          ? err.message
          : 'Could not load global leaderboard.'
      );
    } finally {
      setLeaderboardLoading(false);
    }
  }, []);

  // Attach realtime onSnapshot listeners only when auth is ready and user is authenticated
  useEffect(() => {
    if (!authReady || !user) return;
    setLeaderboardLoading(true);
    setLeaderboardError(null);
    const unsubRuns = subscribeLeaderboard(
      (entries) => {
        setLeaderboardEntries(entries);
        setLeaderboardSynced(true);
        setLeaderboardLoading(false);
        setLeaderboardError(null);
        const pendingRunId = pendingSubmissionRef.current?.runId;
        if (pendingRunId && entries.some((e) => e.id === pendingRunId)) {
          setPendingSubmission(null);
        }
      },
      (err) => {
        setLeaderboardLoading(false);
        setLeaderboardError(err.message);
      }
    );
    const unsubStats = subscribePlayerStats(
      (stats) => {
        setPlayerStats(stats);
      },
      () => {
        // Non-fatal; fallback defaults to 1000 Elo
      }
    );
    return () => {
      unsubRuns();
      unsubStats();
    };
  }, [authReady, user]);

  // Load public leaderboard & Elo entries once on boot for signed-out guests
  const initialGuestFetchDoneRef = useRef(false);
  useEffect(() => {
    if (!authReady || user || initialGuestFetchDoneRef.current) return;
    initialGuestFetchDoneRef.current = true;
    void refreshLeaderboard();
  }, [authReady, user, refreshLeaderboard]);

  const lastRemoteGhostsRef = useRef<{
    seed: string;
    ghosts: GhostRecording[];
    ownCloudPb: GhostRecording | null;
  }>({ seed: initialTrack.seed, ghosts: [], ownCloudPb: null });
  const lastEngineGhostSigRef = useRef<string>('');
  const pinnedGhostRunIdRef = useRef<string | null>(pinnedGhostRunId);
  pinnedGhostRunIdRef.current = pinnedGhostRunId;

  const resolveValidLocalPbGhost = useCallback((seed: string): GhostRecording | null => {
    const candidate = getBestGhostCandidate(seed);
    if (!candidate.ghost) return null;
    const activeUser = userRef.current;
    const activeStats = activeUser
      ? playerStatsRef.current.find((s) => s.uid === activeUser.uid) ?? null
      : null;
    const valid = isLocalPbGhostValid({
      seed,
      localPbGhost: candidate.ghost,
      isImportedGhost: candidate.isImported,
      userUid: activeUser?.uid ?? null,
      leaderboardEntries: leaderboardEntriesRef.current,
      leaderboardSynced: leaderboardSyncedRef.current,
      isBanned: Boolean(activeStats?.isBanned),
      pendingRun: pendingSubmissionRef.current,
    });
    return valid ? candidate.ghost : null;
  }, []);

  const applyTrackGhosts = useCallback(
    (
      remoteGhosts: GhostRecording[],
      seed: string,
      pinnedId: string | null,
      displayNameOverride?: string | null,
      ownCloudPbOverride?: GhostRecording | null
    ) => {
      const localPb = resolveValidLocalPbGhost(seed) ?? ownCloudPbOverride ?? null;
      const activeName = displayNameOverride ?? profileRef.current?.displayName;
      const localTagged: GhostRecording | null = localPb
        ? {
            ...localPb,
            label: activeName ? `${activeName} (PB)` : 'YOU (PB)',
          }
        : null;

      const combined = mergeGhostRecordings(remoteGhosts, localTagged, pinnedId);
      const sig = `${seed}::${getGhostListSignature(combined)}`;
      if (sig !== lastEngineGhostSigRef.current) {
        lastEngineGhostSigRef.current = sig;
        setTrackGhosts(combined);
        engineRef.current?.setGhostRecordings(combined);
      }
      return combined;
    },
    [resolveValidLocalPbGhost]
  );

  const isRacingNow = gameState === 'playing' || gameState === 'paused';

  // Sync local PB ghost immediately; lazy-fetch remote opponent ghost poses only while actively racing
  useEffect(() => {
    let cancelled = false;
    if (lastRemoteGhostsRef.current.seed !== track.seed) {
      lastRemoteGhostsRef.current = {
        seed: track.seed,
        ghosts: [],
        ownCloudPb: null,
      };
    }

    const validLocalPb = resolveValidLocalPbGhost(track.seed);
    const ownCloudPbEntry =
      !validLocalPb && user && leaderboardSynced && !myPlayerStats?.isBanned
        ? filterAndSortLeaderboard(leaderboardEntries, {
            seedFilter: track.seed,
            playerUidFilter: user.uid,
          }).find((e) => e.hasGhost === true) ?? null
        : null;

    // Preserve already-fetched remote ghosts for the same seed so mid-race snapshot refreshes never wipe active opponents
    applyTrackGhosts(
      lastRemoteGhostsRef.current.ghosts,
      track.seed,
      pinnedGhostRunId,
      profile?.displayName,
      validLocalPb ? null : lastRemoteGhostsRef.current.ownCloudPb
    );

    if (!isRacingNow || !showGhost || !leaderboardSynced) {
      return () => {
        cancelled = true;
      };
    }

    const ownCloudPbPromise = ownCloudPbEntry
      ? fetchLeaderboardGhost(ownCloudPbEntry.id, { includeInputs: false })
          .then((g) =>
            g
              ? {
                  ...g,
                  id: ownCloudPbEntry.id,
                  carColor: ownCloudPbEntry.carColor,
                  timeMs: ownCloudPbEntry.timeMs,
                }
              : null
          )
          .catch(() => null)
      : Promise.resolve<GhostRecording | null>(null);

    void Promise.all([
      fetchTrackLeaderboardGhosts(
        leaderboardEntries,
        track.seed,
        user?.uid ?? null,
        {
          pinnedRunId: pinnedGhostRunId,
          maxGhosts: 4,
          includeOwnFallback: !validLocalPb && !ownCloudPbEntry,
        }
      ),
      ownCloudPbPromise,
    ]).then(([remoteGhosts, ownCloudPb]) => {
      if (cancelled || trackRef.current.seed !== track.seed) return;
      lastRemoteGhostsRef.current = {
        seed: track.seed,
        ghosts: remoteGhosts,
        ownCloudPb,
      };
      applyTrackGhosts(
        remoteGhosts,
        track.seed,
        pinnedGhostRunId,
        profile?.displayName,
        ownCloudPb
      );
    });

    return () => {
      cancelled = true;
    };
  }, [
    isRacingNow,
    showGhost,
    track.seed,
    leaderboardEntries,
    leaderboardSynced,
    user,
    myPlayerStats?.isBanned,
    pendingSubmission,
    pinnedGhostRunId,
    records,
    profile?.displayName,
    resolveValidLocalPbGhost,
    applyTrackGhosts,
  ]);

  // Sync document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = gameState;
  }, [gameState]);

  const submitFinishToLeaderboard = useCallback(
    async (
      activeUser: User,
      activeProfile: UserProfile | null,
      activeTrack: TrackData,
      payload: RaceFinishPayload,
      localRecordId?: string
    ) => {
      setSubmissionStatus('submitting');
      setSubmissionError(null);
      setLastEloUpdate(null);

      const currentStats = playerStatsRef.current.find(
        (s) => s.uid === activeUser.uid
      );
      if (currentStats?.isBanned) {
        if (localRecordId) {
          setRecords(markRaceRecordSyncStatus(localRecordId, 'failed'));
        }
        setSubmissionStatus('error');
        setSubmissionError(
          currentStats.banReason
            ? `Account banned: ${currentStats.banReason}`
            : 'Your account is banned from posting leaderboard runs.'
        );
        return;
      }

      const priorEntriesSnapshot = leaderboardEntriesRef.current;
      const priorStatsSnapshot = playerStatsRef.current;
      setPendingSubmission({ seed: activeTrack.seed, timeMs: payload.timeMs });

      try {
        const runId = await submitRaceTime({
          user: activeUser,
          profile: activeProfile,
          seed: activeTrack.seed,
          mode: activeTrack.mode,
          biome: activeTrack.biome,
          timeMs: payload.timeMs,
          maxSpeed: payload.maxSpeed,
          maxBackwardSpeed: payload.maxBackwardSpeed,
          usedFrenzy: payload.usedFrenzy,
          carColor: garageRef.current.bodyColor,
          ghostFrames: payload.ghost.frames,
        });
        if (localRecordId) {
          setRecords(markRaceRecordSyncStatus(localRecordId, 'posted', runId));
        }
        if (leaderboardEntriesRef.current.some((e) => e.id === runId)) {
          setPendingSubmission(null);
        } else {
          setPendingSubmission({
            seed: activeTrack.seed,
            timeMs: payload.timeMs,
            runId,
          });
        }
        const eloResult = await updateOwnEloAfterRace({
          user: activeUser,
          profile: activeProfile,
          carColor: garageRef.current.bodyColor,
          seed: activeTrack.seed,
          timeMs: payload.timeMs,
          leaderboardEntries: priorEntriesSnapshot,
          playerStatsList: priorStatsSnapshot,
        });
        setLastEloUpdate(eloResult);
        setSubmissionStatus('submitted');
      } catch (err) {
        setPendingSubmission(null);
        if (localRecordId) {
          setRecords(markRaceRecordSyncStatus(localRecordId, 'failed'));
        }
        setSubmissionStatus('error');
        setSubmissionError(
          err instanceof Error ? err.message : 'Leaderboard upload failed.'
        );
      }
    },
    []
  );

  const handleRaceFinish = useCallback(
    (payload: RaceFinishPayload) => {
      const activeTrack = trackRef.current;
      const activeUser = userRef.current;
      const activeStats = activeUser
        ? playerStatsRef.current.find((s) => s.uid === activeUser.uid) ?? null
        : null;
      const prevBest = computeEffectivePersonalBestMs({
        seed: activeTrack.seed,
        userUid: activeUser?.uid ?? null,
        leaderboardEntries: leaderboardEntriesRef.current,
        leaderboardSynced: leaderboardSyncedRef.current,
        localRecords: recordsRef.current,
        isBanned: Boolean(activeStats?.isBanned),
        pendingRun: pendingSubmissionRef.current,
      });
      setPreviousBestOnFinish(prevBest);

      const localRecordId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const updated = saveRaceRecord({
        id: localRecordId,
        seed: activeTrack.seed,
        mode: activeTrack.mode,
        biome: activeTrack.biome,
        timeMs: payload.timeMs,
        dateIso: new Date().toISOString(),
        usedFrenzy: payload.usedFrenzy,
        maxSpeed: payload.maxSpeed,
        maxBackwardSpeed: payload.maxBackwardSpeed,
        ghost: payload.ghost,
        syncStatus: activeUser ? 'local' : undefined,
      });
      setRecords(updated);

      setRaceResult(payload);
      setShowPostRaceLeaderboard(false);
      setSubmissionStatus('idle');
      setSubmissionError(null);
      setLastEloUpdate(null);
      setGameState('gameover');
      document.body.dataset.state = 'gameover';
      engineRef.current?.setGameMode('gameover');

      if (activeUser) {
        void submitFinishToLeaderboard(
          activeUser,
          profileRef.current,
          activeTrack,
          payload,
          localRecordId
        );
      }
    },
    [submitFinishToLeaderboard]
  );

  const handleCheckpointPass = useCallback((idx: number) => {
    clearTimeout(bannerTimerRef.current);
    setCheckpointBanner(`Checkpoint ${idx + 1} Cleared`);
    bannerTimerRef.current = window.setTimeout(() => {
      setCheckpointBanner(null);
    }, 1100);
  }, []);

  // Mount SceneEngine once
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const initialGhost = getBestGhostCandidate(initialTrack.seed).ghost;
    const engine = new SceneEngine(
      container,
      initialTrack,
      loadGarageConfig(),
      loadSettings(),
      {
        onHudUpdate: (hud) => setTelemetry(hud),
        onReplayUpdate: (rep) => setReplayTelemetry(rep),
        onRaceFinish: handleRaceFinish,
        onCheckpointPass: handleCheckpointPass,
        onContextLost: (lost) => setContextLost(lost),
      }
    );
    engine.setGhostRecording(initialGhost);
    engine.setGameMode(autostart ? 'playing' : 'title');
    engineRef.current = engine;

    return () => {
      clearTimeout(bannerTimerRef.current);
      engine.dispose();
      engineRef.current = null;
    };
  }, [autostart, handleCheckpointPass, handleRaceFinish, initialTrack]);

  const trackGhostsRef = useRef<GhostRecording[]>([]);
  trackGhostsRef.current = trackGhosts;

  const switchTrack = useCallback(
    (nextTrack: TrackData) => {
      engineRef.current?.stopReplay();
      setReplayGhost(null);
      setReplayTelemetry(null);
      setTrack(nextTrack);
      setPinnedGhostRunId(null);
      pinnedGhostRunIdRef.current = null;
      lastRemoteGhostsRef.current = {
        seed: nextTrack.seed,
        ghosts: [],
        ownCloudPb: null,
      };
      lastEngineGhostSigRef.current = '';
      const ghost = resolveValidLocalPbGhost(nextTrack.seed);
      const initialList = ghost ? [ghost] : [];
      setTrackGhosts(initialList);
      engineRef.current?.loadTrack(nextTrack, initialList);
    },
    [resolveValidLocalPbGhost]
  );

  const ensureEngineGhostsSynced = useCallback(() => {
    const seed = trackRef.current.seed;
    const pb = resolveValidLocalPbGhost(seed);
    const desired =
      trackGhostsRef.current.length > 0
        ? trackGhostsRef.current
        : pb
          ? [pb]
          : [];
    const sig = `${seed}::${getGhostListSignature(desired)}`;
    if (sig !== lastEngineGhostSigRef.current) {
      lastEngineGhostSigRef.current = sig;
      engineRef.current?.setGhostRecordings(desired);
    }
  }, [resolveValidLocalPbGhost]);

  const startRace = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    engineRef.current?.stopReplay();
    setReplayGhost(null);
    setReplayTelemetry(null);
    setSubModal(null);
    setRaceResult(null);
    setShowPostRaceLeaderboard(false);
    setCheckpointBanner(null);
    engineRef.current?.unlockAudio();
    ensureEngineGhostsSynced();
    engineRef.current?.resetRun();
    engineRef.current?.setGameMode('playing');
    setGameState('playing');
    document.body.dataset.state = 'playing';
  }, [ensureEngineGhostsSynced]);

  const restartRace = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    engineRef.current?.stopReplay();
    setReplayGhost(null);
    setReplayTelemetry(null);
    setRaceResult(null);
    setShowPostRaceLeaderboard(false);
    setCheckpointBanner(null);
    engineRef.current?.unlockAudio();
    ensureEngineGhostsSynced();
    engineRef.current?.resetRun();
    engineRef.current?.setGameMode('playing');
    setGameState('playing');
    document.body.dataset.state = 'playing';
  }, [ensureEngineGhostsSynced]);

  const recoverCheckpoint = useCallback(() => {
    engineRef.current?.recoverCheckpoint();
  }, []);

  const cycleCamera = useCallback(() => {
    const idx = CAMERA_CYCLE.indexOf(cameraModeRef.current);
    const next = CAMERA_CYCLE[(idx + 1) % CAMERA_CYCLE.length];
    setCameraMode(next);
    engineRef.current?.setCameraMode(next);
  }, []);

  const toggleGhost = useCallback(() => {
    const next = !showGhostRef.current;
    setShowGhost(next);
    engineRef.current?.setShowGhost(next);
    const nextSettings = { ...loadSettings(), showGhost: next };
    setSettings(nextSettings);
    saveSettings(nextSettings);
  }, []);

  const openPause = useCallback(() => {
    if (gameStateRef.current !== 'playing') return;
    setGameState('paused');
    document.body.dataset.state = 'paused';
    engineRef.current?.setGameMode('paused');
  }, []);

  const resumeRace = useCallback(() => {
    setGameState('playing');
    document.body.dataset.state = 'playing';
    engineRef.current?.setGameMode('playing');
  }, []);

  const returnToMenu = useCallback(() => {
    engineRef.current?.stopReplay();
    setReplayGhost(null);
    setReplayTelemetry(null);
    setRaceResult(null);
    setSubModal(null);
    engineRef.current?.resetRun();
    engineRef.current?.setGameMode('title');
    setGameState('title');
    document.body.dataset.state = 'title';
  }, []);

  const exitReplay = useCallback(() => {
    engineRef.current?.stopReplay();
    setReplayGhost(null);
    setReplayTelemetry(null);
    const returnTarget = replayReturnTargetRef.current;
    if (returnTarget === 'gameover' || returnTarget === 'gameover-leaderboard') {
      engineRef.current?.setGameMode('gameover');
      setShowPostRaceLeaderboard(returnTarget === 'gameover-leaderboard');
      setGameState('gameover');
      document.body.dataset.state = 'gameover';
      return;
    }
    engineRef.current?.resetRun();
    engineRef.current?.setGameMode('title');
    setGameState('title');
    document.body.dataset.state = 'title';
    if (returnTarget === 'leaderboard' || returnTarget === 'history') {
      setSubModal({ type: returnTarget });
    } else {
      setSubModal(null);
    }
  }, []);

  // Global keyboard shortcuts (R, F/Backspace, C, G, Esc, Enter/Space on title)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        (target?.tagName === 'INPUT' &&
          (target as HTMLInputElement).type !== 'range') ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if (e.code === 'Escape') {
        e.preventDefault();
        if (showAdminModalRef.current) {
          setShowAdminModal(false);
        } else if (gameStateRef.current === 'replay') {
          exitReplay();
        } else if (gameStateRef.current === 'playing') {
          openPause();
        } else if (gameStateRef.current === 'paused') {
          resumeRace();
        } else if (gameStateRef.current === 'title' && subModalRef.current) {
          setSubModal(null);
        }
        return;
      }

      if (isInput) return;

      if (gameStateRef.current === 'replay') {
        if (e.code === 'Space') {
          e.preventDefault();
          const playingNow = Boolean(replayTelemetryRef.current?.playing);
          engineRef.current?.setReplayPlaying(!playingNow);
        } else if (e.code === 'KeyC') {
          e.preventDefault();
          cycleCamera();
        } else if (e.code === 'KeyR' || e.code === 'KeyF') {
          e.preventDefault();
          engineRef.current?.restartReplay();
        } else if (e.code === 'ArrowLeft') {
          e.preventDefault();
          const cur = replayTelemetryRef.current?.currentTimeMs ?? 0;
          engineRef.current?.seekReplay(Math.max(0, cur - 2000));
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          const cur = replayTelemetryRef.current?.currentTimeMs ?? 0;
          const dur = replayTelemetryRef.current?.durationMs ?? 0;
          engineRef.current?.seekReplay(Math.min(dur, cur + 2000));
        }
        return;
      }

      if (
        gameStateRef.current === 'title' &&
        !subModalRef.current &&
        !showAdminModalRef.current
      ) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          startRace();
        }
        return;
      }

      if (gameStateRef.current === 'playing') {
        if (e.code === 'KeyR') {
          e.preventDefault();
          recoverCheckpoint();
        } else if (e.code === 'KeyF' || e.code === 'Backspace') {
          e.preventDefault();
          restartRace();
        } else if (e.code === 'KeyC') {
          e.preventDefault();
          cycleCamera();
        } else if (e.code === 'KeyG') {
          e.preventDefault();
          toggleGhost();
        }
      } else if (gameStateRef.current === 'paused') {
        if (e.code === 'KeyF' || e.code === 'Backspace') {
          e.preventDefault();
          restartRace();
        } else if (e.code === 'KeyR') {
          e.preventDefault();
          resumeRace();
          recoverCheckpoint();
        } else if (e.code === 'KeyC') {
          e.preventDefault();
          cycleCamera();
        } else if (e.code === 'KeyG') {
          e.preventDefault();
          toggleGhost();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    cycleCamera,
    exitReplay,
    openPause,
    recoverCheckpoint,
    restartRace,
    resumeRace,
    startRace,
    toggleGhost,
  ]);

  const handleOpenMode = (mode: MapMode) => {
    if (mode === 'daily') {
      const daily = generateTrack(getDailySeed(), 'daily');
      switchTrack(daily);
    } else if (mode === 'random') {
      const rnd = generateTrack(generateRandomSeed(), 'random');
      switchTrack(rnd);
    }
    setSubModal({ type: 'preview', mode });
  };

  const handleGenerateRandom = () => {
    const rnd = generateTrack(generateRandomSeed(), 'random');
    switchTrack(rnd);
  };

  const handleApplySeed = (seed: string) => {
    const seeded = generateTrack(seed, 'seeded');
    switchTrack(seeded);
  };

  const handleSwitchDaily = () => {
    const daily = generateTrack(getDailySeed(), 'daily');
    switchTrack(daily);
  };

  const handleGarageChange = (next: GarageConfig) => {
    setGarage(next);
    saveGarageConfig(next);
    engineRef.current?.setGarageConfig(next);
    if (user && profile) {
      void updateUserProfile(user.uid, {
        displayName: profile.displayName,
        carColor: next.bodyColor,
      })
        .then((updated) => setProfile(updated))
        .catch(() => {
          // Non-fatal; local garage config is already saved
        });
    }
  };

  const handleSignIn = async () => {
    const signedUser = await signInWithGoogle();
    const loaded = await ensureAndLoadUserProfile(
      signedUser,
      garageRef.current.bodyColor
    );
    await ensureAndLoadPlayerStats(
      signedUser,
      loaded.displayName,
      loaded.carColor
    ).catch(() => undefined);
    const hasDoc = await checkHasAdminDoc(signedUser.uid);
    setHasAdminDoc(hasDoc);
    setUser(signedUser);
    setProfile(loaded);
  };

  const handleSignOut = async () => {
    await signOutAccount();
    setUser(null);
    setProfile(null);
    setHasAdminDoc(false);
    setShowAdminModal(false);
    setPendingSubmission(null);
  };

  const handleUpdateProfileName = async (displayName: string) => {
    if (!user) return;
    const updated = await updateUserProfile(user.uid, {
      displayName,
      carColor: garage.bodyColor,
    });
    setProfile(updated);
  };

  const handleAdminDeleteRun = async (runId: string) => {
    const target = leaderboardEntriesRef.current.find((e) => e.id === runId);
    await adminDeleteRun(runId);
    setLeaderboardEntries((prev) => prev.filter((e) => e.id !== runId));
    if (pinnedGhostRunIdRef.current === runId) {
      setPinnedGhostRunId(null);
    }
    if (!userRef.current || !target || target.playerUid === userRef.current.uid) {
      setRecords(
        deleteMatchingLocalRaceRecords([
          { runId, seed: target?.seed, timeMs: target?.timeMs },
        ])
      );
    }
  };

  const handleAdminDeletePlayerRuns = async (
    playerUid: string,
    runIds: string[]
  ) => {
    const deletedSet = new Set(runIds);
    const targets = leaderboardEntriesRef.current
      .filter((e) => deletedSet.has(e.id))
      .map((e) => ({ runId: e.id, seed: e.seed, timeMs: e.timeMs }));
    await adminDeleteRunsForPlayer(runIds);
    setLeaderboardEntries((prev) => prev.filter((e) => !deletedSet.has(e.id)));
    if (
      pinnedGhostRunIdRef.current &&
      deletedSet.has(pinnedGhostRunIdRef.current)
    ) {
      setPinnedGhostRunId(null);
    }
    if (!userRef.current || userRef.current.uid === playerUid) {
      setRecords(
        deleteMatchingLocalRaceRecords(
          targets.length > 0 ? targets : runIds.map((runId) => ({ runId }))
        )
      );
    }
  };

  const handleAdminSetPlayerBan = async (
    player: EloLeaderboardRow,
    isBanned: boolean,
    reason?: string
  ) => {
    await adminSetPlayerBan({
      targetUid: player.uid,
      fallbackName: player.displayName,
      fallbackCarColor: player.carColor,
      isBanned,
      banReason: reason,
    });
  };

  const handleAdminSetPlayerElo = async (
    player: EloLeaderboardRow,
    elo: number
  ) => {
    await adminSetPlayerElo({
      targetUid: player.uid,
      fallbackName: player.displayName,
      fallbackCarColor: player.carColor,
      elo,
    });
  };

  const handleOpenLeaderboard = () => {
    setSubModal({ type: 'leaderboard' });
    if (!user && !leaderboardSynced && !leaderboardLoading) {
      void refreshLeaderboard();
    }
  };

  const handleRaceLeaderboardGhost = (entry: LeaderboardEntry) => {
    const targetSeed = entry.seed;
    if (targetSeed !== trackRef.current.seed) {
      const nextTrack = generateTrack(targetSeed, 'seeded');
      trackRef.current = nextTrack;
      setTrack(nextTrack);
      lastRemoteGhostsRef.current = {
        seed: nextTrack.seed,
        ghosts: [],
        ownCloudPb: null,
      };
      lastEngineGhostSigRef.current = '';
      const pb = resolveValidLocalPbGhost(nextTrack.seed);
      engineRef.current?.loadTrack(nextTrack, pb ? [pb] : []);
    }

    setPinnedGhostRunId(entry.id);
    pinnedGhostRunIdRef.current = entry.id;

    if (!showGhostRef.current) {
      setShowGhost(true);
      showGhostRef.current = true;
      engineRef.current?.setShowGhost(true);
    }

    const existingRemote =
      lastRemoteGhostsRef.current.seed === targetSeed
        ? lastRemoteGhostsRef.current.ghosts
        : [];
    const immediateList = applyTrackGhosts(
      existingRemote,
      targetSeed,
      entry.id,
      undefined,
      lastRemoteGhostsRef.current.seed === targetSeed
        ? lastRemoteGhostsRef.current.ownCloudPb
        : null
    );
    trackGhostsRef.current = immediateList;

    startRace();

    void fetchLeaderboardGhost(entry.id)
      .then((fetched) => {
        if (!fetched || trackRef.current.seed !== targetSeed) return;
        const tagged: GhostRecording = {
          ...fetched,
          id: entry.id,
          label: entry.playerName,
          carColor: entry.carColor,
          timeMs: entry.timeMs,
        };
        const currentRemote =
          lastRemoteGhostsRef.current.seed === targetSeed
            ? lastRemoteGhostsRef.current.ghosts
            : [];
        const updatedRemote = [
          tagged,
          ...currentRemote.filter((g) => g.id !== entry.id),
        ];
        lastRemoteGhostsRef.current = {
          seed: targetSeed,
          ghosts: updatedRemote,
          ownCloudPb:
            lastRemoteGhostsRef.current.seed === targetSeed
              ? lastRemoteGhostsRef.current.ownCloudPb
              : null,
        };
        const combined = applyTrackGhosts(
          updatedRemote,
          targetSeed,
          pinnedGhostRunIdRef.current,
          undefined,
          lastRemoteGhostsRef.current.ownCloudPb
        );
        trackGhostsRef.current = combined;
      })
      .catch(() => {
        // Non-fatal; track ghost sync effect will retry if available
      });
  };

  const handleRaceTrackGhosts = () => {
    setPinnedGhostRunId(null);
    pinnedGhostRunIdRef.current = null;
    if (!showGhostRef.current) {
      setShowGhost(true);
      showGhostRef.current = true;
      engineRef.current?.setShowGhost(true);
    }
    const seed = trackRef.current.seed;
    const currentRemote =
      lastRemoteGhostsRef.current.seed === seed
        ? lastRemoteGhostsRef.current.ghosts
        : [];
    const immediateList = applyTrackGhosts(
      currentRemote,
      seed,
      null,
      undefined,
      lastRemoteGhostsRef.current.seed === seed
        ? lastRemoteGhostsRef.current.ownCloudPb
        : null
    );
    trackGhostsRef.current = immediateList;
    startRace();

    void fetchTrackLeaderboardGhosts(
      leaderboardEntries,
      seed,
      userRef.current?.uid ?? null,
      { pinnedRunId: null, maxGhosts: 4, includeOwnFallback: true }
    ).then((remoteGhosts) => {
      if (trackRef.current.seed !== seed) return;
      const ownCloudPb =
        lastRemoteGhostsRef.current.seed === seed
          ? lastRemoteGhostsRef.current.ownCloudPb
          : null;
      lastRemoteGhostsRef.current = {
        seed,
        ghosts: remoteGhosts,
        ownCloudPb,
      };
      const combined = applyTrackGhosts(
        remoteGhosts,
        seed,
        null,
        undefined,
        ownCloudPb
      );
      trackGhostsRef.current = combined;
    });
  };

  const startWatchingGhost = (
    ghost: GhostRecording,
    returnTarget:
      | 'title'
      | 'history'
      | 'leaderboard'
      | 'gameover'
      | 'gameover-leaderboard',
    modeHint?: MapMode
  ) => {
    if (!ghost.frames || ghost.frames.length === 0) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    replayReturnTargetRef.current = returnTarget;

    if (ghost.seed !== trackRef.current.seed) {
      const nextTrack = generateTrack(ghost.seed, modeHint ?? 'seeded');
      trackRef.current = nextTrack;
      setTrack(nextTrack);
      setPinnedGhostRunId(null);
      pinnedGhostRunIdRef.current = null;
      lastRemoteGhostsRef.current = {
        seed: nextTrack.seed,
        ghosts: [],
        ownCloudPb: null,
      };
      lastEngineGhostSigRef.current = '';
      const pb = resolveValidLocalPbGhost(nextTrack.seed);
      engineRef.current?.loadTrack(nextTrack, pb ? [pb] : []);
    }

    setSubModal(null);
    setShowPostRaceLeaderboard(false);
    setReplayGhost(ghost);
    setGameState('replay');
    document.body.dataset.state = 'replay';
    engineRef.current?.startGhostReplay(ghost);
  };

  const handleWatchLeaderboardGhost = async (
    entry: LeaderboardEntry,
    returnTarget: 'leaderboard' | 'gameover-leaderboard'
  ) => {
    setWatchingRunId(entry.id);
    setLeaderboardError(null);
    try {
      const fetched = await fetchLeaderboardGhost(entry.id, {
        includeInputs: true,
      });
      if (!fetched || fetched.frames.length === 0) {
        setLeaderboardError('Ghost replay data could not be found for this run.');
        return;
      }
      const tagged: GhostRecording = {
        ...fetched,
        id: entry.id,
        label: entry.playerName,
        carColor: entry.carColor,
        timeMs: entry.timeMs,
      };
      startWatchingGhost(tagged, returnTarget, entry.mode);
    } catch (err) {
      setLeaderboardError(
        err instanceof Error ? err.message : 'Failed to load ghost replay.'
      );
    } finally {
      setWatchingRunId(null);
    }
  };

  const handleWatchLocalRecord = (record: RaceRecord) => {
    if (!record.ghost || record.ghost.frames.length === 0) return;
    const tagged: GhostRecording = {
      ...record.ghost,
      label: profileRef.current?.displayName || 'Your Run',
    };
    startWatchingGhost(tagged, 'history', record.mode);
  };

  const handleRaceWatchedGhost = () => {
    const ghost = replayGhostRef.current;
    if (!ghost) {
      startRace();
      return;
    }
    if (!showGhostRef.current) {
      setShowGhost(true);
      showGhostRef.current = true;
      engineRef.current?.setShowGhost(true);
    }
    if (ghost.id) {
      setPinnedGhostRunId(ghost.id);
      pinnedGhostRunIdRef.current = ghost.id;
    }
    const existingRemote =
      lastRemoteGhostsRef.current.seed === ghost.seed
        ? lastRemoteGhostsRef.current.ghosts
        : [];
    const nextRemote = ghost.id
      ? [ghost, ...existingRemote.filter((g) => g.id !== ghost.id)]
      : existingRemote;
    lastRemoteGhostsRef.current = {
      seed: ghost.seed,
      ghosts: nextRemote,
      ownCloudPb:
        lastRemoteGhostsRef.current.seed === ghost.seed
          ? lastRemoteGhostsRef.current.ownCloudPb
          : null,
    };
    const combined = ghost.id
      ? applyTrackGhosts(
          nextRemote,
          ghost.seed,
          ghost.id,
          undefined,
          lastRemoteGhostsRef.current.ownCloudPb
        )
      : (() => {
          const merged = [ghost, ...applyTrackGhosts(
            nextRemote,
            ghost.seed,
            null,
            undefined,
            lastRemoteGhostsRef.current.ownCloudPb
          ).filter((g) => g.timeMs !== ghost.timeMs || g.id !== undefined)];
          setTrackGhosts(merged);
          engineRef.current?.setGhostRecordings(merged);
          lastEngineGhostSigRef.current = `${ghost.seed}::${getGhostListSignature(merged)}`;
          return merged;
        })();
    trackGhostsRef.current = combined;
    startRace();
  };

  const handleSettingsChange = (next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    setCameraMode(next.defaultCamera);
    setShowGhost(next.showGhost);
    engineRef.current?.setCameraMode(next.defaultCamera);
    engineRef.current?.setSettings(next);
  };

  const handleImportGhost = (ghost: GhostRecording) => {
    saveImportedGhost(ghost);
    const seeded = generateTrack(ghost.seed, 'seeded');
    switchTrack(seeded);
    startRace();
  };

  const handleTouchInput = (partial: Partial<ControlInput>) => {
    engineRef.current?.setTouchInput(partial);
  };

  const showTouchControls =
    gameState === 'playing' &&
    (settings.touchControls === 'on' ||
      (settings.touchControls === 'auto' && isTouchDevice));

  const pinnedGhostEntry = pinnedGhostRunId
    ? leaderboardEntries.find((e) => e.id === pinnedGhostRunId) ?? null
    : null;

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-950">
      {/* Dedicated Isolated WebGL Canvas Container */}
      <div ref={canvasMountRef} className="fixed inset-0" />

      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 text-slate-100 p-6">
          <div className="max-w-sm text-center">
            <h2 className="font-display text-xl font-bold">
              Graphics Context Paused
            </h2>
            <p className="text-sm text-slate-300 mt-2">
              Restoring WebGL rendering context...
            </p>
          </div>
        </div>
      )}

      {/* Title Screen */}
      {gameState === 'title' && (
        <TitleMenu
          currentTrack={track}
          personalBestMs={personalBestMs}
          accountName={
            user ? profile?.displayName ?? user.displayName ?? 'Driver' : null
          }
          accountCarColor={profile?.carColor ?? garage.bodyColor}
          accountElo={user ? myPlayerStats?.elo ?? 1000 : null}
          isAdmin={isAdmin}
          isBanned={Boolean(myPlayerStats?.isBanned)}
          onRaceNow={startRace}
          onOpenMode={handleOpenMode}
          onOpenLeaderboard={handleOpenLeaderboard}
          onOpenAccount={() => setSubModal({ type: 'account' })}
          onOpenAdmin={() => setShowAdminModal(true)}
          onOpenGarage={() => setSubModal({ type: 'garage' })}
          onOpenSettings={() => setSubModal({ type: 'settings' })}
          onOpenHistory={() => setSubModal({ type: 'history' })}
        />
      )}

      {/* Title Sub-Modals */}
      {gameState === 'title' && subModal?.type === 'preview' && (
        <TrackPreviewModal
          mode={subModal.mode}
          track={track}
          personalBestMs={personalBestMs}
          onGenerateRandom={handleGenerateRandom}
          onApplySeed={handleApplySeed}
          onSwitchDaily={handleSwitchDaily}
          onOpenLeaderboard={handleOpenLeaderboard}
          onStartRace={startRace}
          onClose={() => setSubModal(null)}
        />
      )}

      {gameState === 'title' && subModal?.type === 'leaderboard' && (
        <LeaderboardModal
          currentSeed={track.seed}
          entries={leaderboardEntries}
          playerStats={playerStats}
          loading={leaderboardLoading}
          error={leaderboardError}
          user={user}
          isAdmin={isAdmin}
          pinnedGhostRunId={pinnedGhostRunId}
          onRefresh={() => void refreshLeaderboard()}
          onSignIn={handleSignIn}
          onPlaySeed={(seed) => {
            switchTrack(generateTrack(seed, 'seeded'));
            startRace();
          }}
          onRaceGhost={handleRaceLeaderboardGhost}
          onWatchGhost={(entry) =>
            void handleWatchLeaderboardGhost(entry, 'leaderboard')
          }
          watchingRunId={watchingRunId}
          onRaceTrackGhosts={handleRaceTrackGhosts}
          onAdminDeleteRun={handleAdminDeleteRun}
          onOpenAdmin={() => setShowAdminModal(true)}
          onClose={() => setSubModal(null)}
        />
      )}

      {gameState === 'title' && subModal?.type === 'account' && (
        <AccountModal
          authReady={authReady}
          user={user}
          profile={profile}
          playerStats={myPlayerStats}
          isAdmin={isAdmin}
          carColor={garage.bodyColor}
          entries={leaderboardEntries}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onUpdateProfile={handleUpdateProfileName}
          onOpenAdmin={() => setShowAdminModal(true)}
          onClose={() => setSubModal(null)}
        />
      )}

      {gameState === 'title' && subModal?.type === 'garage' && (
        <GarageModal
          config={garage}
          onChange={handleGarageChange}
          onClose={() => setSubModal(null)}
        />
      )}

      {gameState === 'title' && subModal?.type === 'settings' && (
        <SettingsModal
          settings={settings}
          onChange={handleSettingsChange}
          onClose={() => setSubModal(null)}
        />
      )}

      {gameState === 'title' && subModal?.type === 'history' && (
        <PastRacesModal
          records={records}
          onPlaySeed={(seed) => {
            switchTrack(generateTrack(seed, 'seeded'));
            startRace();
          }}
          onWatchGhost={handleWatchLocalRecord}
          onImportGhost={handleImportGhost}
          onDeleteRecord={(recordId) => {
            setRecords(deleteRaceRecordById(recordId));
          }}
          onClearHistory={() => {
            clearRaceRecords();
            setRecords([]);
          }}
          onClose={() => setSubModal(null)}
        />
      )}

      {/* Active Race HUD */}
      {gameState === 'playing' && (
        <>
          <RaceHud
            telemetry={telemetry}
            seed={track.seed}
            personalBestMs={personalBestMs}
            cameraMode={cameraMode}
            showGhost={showGhost}
            activeGhostCount={trackGhosts.length}
            activeGhostTarget={pinnedGhostEntry?.playerName ?? null}
            speedUnit={settings.speedUnit}
            checkpointBanner={checkpointBanner}
            onRecover={recoverCheckpoint}
            onRestart={restartRace}
            onCycleCamera={cycleCamera}
            onToggleGhost={toggleGhost}
            onPause={openPause}
          />
          {showTouchControls && (
            <TouchControls onInputChange={handleTouchInput} />
          )}
        </>
      )}

      {/* Ghost Replay Spectator HUD */}
      {gameState === 'replay' && replayGhost && replayTelemetry && (
        <ReplayHud
          ghost={replayGhost}
          replay={replayTelemetry}
          cameraMode={cameraMode}
          speedUnit={settings.speedUnit}
          onTogglePlay={() =>
            engineRef.current?.setReplayPlaying(!replayTelemetry.playing)
          }
          onSeek={(timeMs) => engineRef.current?.seekReplay(timeMs)}
          onRestart={() => engineRef.current?.restartReplay()}
          onChangeSpeed={(spd) => engineRef.current?.setReplaySpeed(spd)}
          onCycleCamera={cycleCamera}
          onRaceGhost={handleRaceWatchedGhost}
          onExit={exitReplay}
        />
      )}

      {/* Pause Modal */}
      {gameState === 'paused' && (
        <PauseModal
          seed={track.seed}
          cameraMode={cameraMode}
          showGhost={showGhost}
          onResume={resumeRace}
          onRestart={restartRace}
          onRecover={() => {
            resumeRace();
            recoverCheckpoint();
          }}
          onCycleCamera={cycleCamera}
          onToggleGhost={toggleGhost}
          onMainMenu={returnToMenu}
        />
      )}

      {/* Post-Race Results Modal */}
      {gameState === 'gameover' && raceResult && !showPostRaceLeaderboard && (
        <ResultsModal
          seed={track.seed}
          result={raceResult}
          previousBestMs={previousBestOnFinish}
          signedInName={
            user ? profile?.displayName ?? user.displayName ?? 'Driver' : null
          }
          submissionStatus={submissionStatus}
          submissionError={submissionError}
          eloUpdate={lastEloUpdate}
          onRetry={restartRace}
          onWatchReplay={
            raceResult.ghost.frames.length > 0
              ? () =>
                  startWatchingGhost(
                    {
                      ...raceResult.ghost,
                      label: profileRef.current?.displayName || 'Your Run',
                    },
                    'gameover',
                    track.mode
                  )
              : undefined
          }
          onGenerateAnother={() => {
            const next = generateTrack(generateRandomSeed(), 'random');
            switchTrack(next);
            startRace();
          }}
          onOpenLeaderboard={() => {
            setShowPostRaceLeaderboard(true);
            if (!user && !leaderboardSynced && !leaderboardLoading) {
              void refreshLeaderboard();
            }
          }}
          onSignInAndPost={async () => {
            const signedUser = await signInWithGoogle();
            const loaded = await ensureAndLoadUserProfile(
              signedUser,
              garageRef.current.bodyColor
            );
            await ensureAndLoadPlayerStats(
              signedUser,
              loaded.displayName,
              loaded.carColor
            ).catch(() => undefined);
            const hasDoc = await checkHasAdminDoc(signedUser.uid);
            setHasAdminDoc(hasDoc);
            setUser(signedUser);
            setProfile(loaded);
            await submitFinishToLeaderboard(
              signedUser,
              loaded,
              trackRef.current,
              raceResult
            );
          }}
          onMainMenu={returnToMenu}
        />
      )}

      {/* Post-Race Leaderboard View */}
      {gameState === 'gameover' && raceResult && showPostRaceLeaderboard && (
        <LeaderboardModal
          currentSeed={track.seed}
          entries={leaderboardEntries}
          playerStats={playerStats}
          loading={leaderboardLoading}
          error={leaderboardError}
          user={user}
          isAdmin={isAdmin}
          pinnedGhostRunId={pinnedGhostRunId}
          onRefresh={() => void refreshLeaderboard()}
          onSignIn={handleSignIn}
          onPlaySeed={(seed) => {
            switchTrack(generateTrack(seed, 'seeded'));
            startRace();
          }}
          onRaceGhost={handleRaceLeaderboardGhost}
          onWatchGhost={(entry) =>
            void handleWatchLeaderboardGhost(entry, 'gameover-leaderboard')
          }
          watchingRunId={watchingRunId}
          onRaceTrackGhosts={handleRaceTrackGhosts}
          onAdminDeleteRun={handleAdminDeleteRun}
          onOpenAdmin={() => setShowAdminModal(true)}
          onClose={() => setShowPostRaceLeaderboard(false)}
        />
      )}

      {/* Admin Controls Overlay (kaopj) */}
      {isAdmin && user && showAdminModal && (
        <AdminModal
          currentUserUid={user.uid}
          entries={leaderboardEntries}
          playerStats={playerStats}
          onDeleteRun={handleAdminDeleteRun}
          onDeletePlayerRuns={handleAdminDeletePlayerRuns}
          onSetPlayerBan={handleAdminSetPlayerBan}
          onSetPlayerElo={handleAdminSetPlayerElo}
          onClose={() => setShowAdminModal(false)}
        />
      )}
    </div>
  );
}
