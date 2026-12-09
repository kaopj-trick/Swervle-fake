import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SoundEngine } from './audio';
import {
  applyGarageToRig,
  buildGhostCar,
  buildPlayerCar,
  type CarVisualRig,
} from './CarBuilder';
import {
  createInitialVehicleState,
  PHYSICS_CONSTANTS,
  stepVehiclePhysics,
} from './physics';
import { cloneBarriers, stepBarriers } from './barriers';
import {
  buildBarriersScene,
  type BuiltBarriersScene,
} from './BarrierMeshBuilder';
import {
  createCountdownState,
  createRaceSession,
  recoverToCheckpoint,
  sampleGhostAtTime,
  sampleGhostReplay,
  stepCountdown,
  updateRaceSession,
  type CountdownState,
  type GhostReplaySample,
  type RaceSessionState,
} from './raceSession';
import { sampleTrackAt } from './trackGen';
import { buildTrackScene, type BuiltTrackScene } from './TrackMeshBuilder';
import type {
  BarrierObject,
  CameraMode,
  ControlInput,
  CountdownPhase,
  GameSettings,
  GameStateMode,
  GarageConfig,
  GhostRecording,
  SurfaceType,
  TrackData,
  VehicleState,
} from './types';

export interface HudTelemetry {
  elapsedMs: number;
  speed: number;
  backwardSpeed: number;
  frenzyMode: boolean;
  surface: SurfaceType;
  onTrack: boolean;
  drifting: boolean;
  grounded: boolean;
  tippedOver: boolean;
  gear: number;
  gearBoost: boolean;
  rpmNorm: number;
  checkpointIndex: number;
  totalCheckpoints: number;
  progress: number;
  countdown: CountdownPhase;
}

export interface ReplayTelemetry {
  currentTimeMs: number;
  durationMs: number;
  playing: boolean;
  speedMultiplier: number;
  speed: number;
  backwardSpeed: number;
  forwardSpeed: number;
  frenzyMode: boolean;
  drifting: boolean;
  input: ControlInput;
  inputSource: 'recorded' | 'inferred';
  progress: number;
  surface: SurfaceType;
}

export interface RaceFinishPayload {
  timeMs: number;
  usedFrenzy: boolean;
  maxSpeed: number;
  maxBackwardSpeed: number;
  ghost: GhostRecording;
}

export interface SceneEngineCallbacks {
  onHudUpdate: (hud: HudTelemetry) => void;
  onReplayUpdate?: (replay: ReplayTelemetry) => void;
  onRaceFinish: (payload: RaceFinishPayload) => void;
  onCheckpointPass?: (index: number) => void;
  onContextLost?: (lost: boolean) => void;
}

const PARTICLE_COUNT = 72;

// Pre-allocated math helpers (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  isFrenzy: boolean;
}

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class SceneEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private sunTarget: THREE.Object3D;
  private isSoftwareGl: boolean;
  private sound = new SoundEngine();

  private track: TrackData;
  private barriers: BarrierObject[] = [];
  private builtTrack: BuiltTrackScene | null = null;
  private builtBarriers: BuiltBarriersScene | null = null;
  private carRig: CarVisualRig;
  private replayRig: CarVisualRig;
  private ghostSlots: {
    recording: GhostRecording;
    rig: ReturnType<typeof buildGhostCar>;
  }[] = [];

  private vehicle: VehicleState;
  private session: RaceSessionState;
  private countdown: CountdownState = createCountdownState();
  private countdownInitialBeeped = false;
  private gameMode: GameStateMode = 'title';
  private cameraMode: CameraMode = 'chase';
  private showGhost = true;
  private garageConfig: GarageConfig;

  private replayGhost: GhostRecording | null = null;
  private replayTimeSec = 0;
  private replayDurationSec = 0;
  private replayPlaying = false;
  private replaySpeed = 1;
  private replayWheelSpin = 0;
  private replayVisualLift = 0;
  private replayLastSample: GhostReplaySample | null = null;
  private replaySurface: SurfaceType = 'asphalt';
  private replayProgress = 0;
  private replayHudTimer = 0;

  private keysHeld = new Set<string>();
  private touchInput: ControlInput = {
    throttle: false,
    reverse: false,
    left: false,
    right: false,
    handbrake: false,
  };

  private callbacks: SceneEngineCallbacks;
  private frameId = 0;
  private lastTime = 0;
  private accumulator = 0;
  private hudTimer = 0;
  private titleOrbitAngle = 0;
  private disposed = false;

  // Smoothed camera & ground-contact visual lift state
  private camPos = new THREE.Vector3(0, 6, 16);
  private camLook = new THREE.Vector3(0, 1, -20);
  private camReverseBlend = 0;
  private camInitialized = false;
  private visualLift = 0;

  // Pooled particle ring buffer
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;

  constructor(
    container: HTMLElement,
    initialTrack: TrackData,
    garage: GarageConfig,
    settings: GameSettings,
    callbacks: SceneEngineCallbacks
  ) {
    this.container = container;
    this.track = initialTrack;
    this.garageConfig = garage;
    this.cameraMode = settings.defaultCamera;
    this.showGhost = settings.showGhost;
    this.callbacks = callbacks;
    this.sound.setConfig(settings.soundEnabled, settings.soundVolume);

    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.setAttribute('data-testid', 'race-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Studio environment map for metallic rims, ice, and clearcoat car paint
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || window.innerWidth) /
        (container.clientHeight || window.innerHeight),
      0.2,
      1200
    );

    // Warm/cool 3-point outdoor lighting rig
    const hemi = new THREE.HemisphereLight(0xcbe8ff, 0x7c5b3e, 0.75);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff4d6, 1.35);
    this.sunLight.position.set(45, 85, 35);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 220;
    const d = 55;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    this.sunLight.target = this.sunTarget;
    this.scene.add(this.sunLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
    rimLight.position.set(-50, 30, -60);
    this.scene.add(rimLight);

    // Car + dedicated Replay Spectator Car
    this.carRig = buildPlayerCar(garage);
    this.scene.add(this.carRig.root);
    this.replayRig = buildPlayerCar({
      bodyColor: '#06B6D4',
      accentColor: '#F8FAFC',
      rimColor: '#CBD5E1',
      spoiler: 'gt',
    });
    this.replayRig.root.visible = false;
    this.scene.add(this.replayRig.root);

    // Pooled drift / Frenzy particle InstancedMesh
    const pGeo = new THREE.DodecahedronGeometry(0.35, 0);
    const pMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.7,
      transparent: true,
      opacity: 0.78,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_COUNT);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.5,
        size: 1,
        isFrenzy: false,
      });
      _dummy.position.set(0, -999, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, _color.setHex(0xe2e8f0));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
    this.scene.add(this.particleMesh);

    this.barriers = cloneBarriers(this.track.barriers);
    this.vehicle = createInitialVehicleState(this.track);
    this.session = createRaceSession(this.track);
    this.rebuildTrackMesh();
    this.syncCarVisuals(0);
    this.updateCamera(0);
    this.renderer.render(this.scene, this.camera);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.lastTime = performance.now();
    this.scheduleNextTick();
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibility);
    this.renderer.domElement.addEventListener(
      'webglcontextlost',
      this.handleContextLost
    );
    this.renderer.domElement.addEventListener(
      'webglcontextrestored',
      this.handleContextRestored
    );
    this.renderer.domElement.addEventListener(
      'gesturestart',
      this.handlePreventCanvasZoom,
      { passive: false }
    );
    this.renderer.domElement.addEventListener(
      'dblclick',
      this.handlePreventCanvasZoom,
      { passive: false }
    );
  }

  private handlePreventCanvasZoom = (e: Event): void => {
    e.preventDefault();
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLost?.(true);
  };

  private handleContextRestored = (): void => {
    this.callbacks.onContextLost?.(false);
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.render(this.scene, this.camera);
  };

  private handleBlur = (): void => {
    this.keysHeld.clear();
  };

  private handleVisibility = (): void => {
    if (document.hidden) {
      this.keysHeld.clear();
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    this.sound.unlock();
    const code = e.code;
    this.keysHeld.add(code);

    if (
      this.gameMode === 'playing' &&
      (code === 'Space' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight')
    ) {
      e.preventDefault();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
  };

  private getCombinedInput(): ControlInput {
    const k = this.keysHeld;
    return {
      throttle:
        k.has('KeyW') || k.has('ArrowUp') || this.touchInput.throttle,
      reverse:
        k.has('KeyS') || k.has('ArrowDown') || this.touchInput.reverse,
      left: k.has('KeyA') || k.has('ArrowLeft') || this.touchInput.left,
      right: k.has('KeyD') || k.has('ArrowRight') || this.touchInput.right,
      handbrake: k.has('Space') || this.touchInput.handbrake,
    };
  }

  setTouchInput(partial: Partial<ControlInput>): void {
    this.sound.unlock();
    this.touchInput = { ...this.touchInput, ...partial };
  }

  unlockAudio(): void {
    this.sound.unlock();
  }

  loadTrack(
    track: TrackData,
    ghosts: GhostRecording[] | GhostRecording | null
  ): void {
    this.track = track;
    if (Array.isArray(ghosts)) {
      this.setGhostRecordings(ghosts);
    } else {
      this.setGhostRecordings(ghosts ? [ghosts] : []);
    }
    this.rebuildTrackMesh();
    this.resetRun();
  }

  private rebuildTrackMesh(): void {
    if (this.builtTrack) {
      this.scene.remove(this.builtTrack.group);
      this.builtTrack.dispose();
      this.builtTrack = null;
    }
    if (this.builtBarriers) {
      this.scene.remove(this.builtBarriers.group);
      this.builtBarriers.dispose();
      this.builtBarriers = null;
    }
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.builtTrack = buildTrackScene(this.track, maxAniso);
    this.scene.add(this.builtTrack.group);

    this.barriers = cloneBarriers(this.track.barriers);
    this.builtBarriers = buildBarriersScene(this.barriers, maxAniso);
    this.scene.add(this.builtBarriers.group);

    this.scene.background = new THREE.Color(this.builtTrack.palette.skyColor);
    this.scene.fog = new THREE.FogExp2(this.builtTrack.palette.fogColor, 0.0026);
  }

  setGameMode(mode: GameStateMode): void {
    this.gameMode = mode;
    this.carRig.root.visible = mode !== 'replay';
    this.replayRig.root.visible = mode === 'replay';
    if (mode !== 'playing') {
      this.keysHeld.clear();
      this.touchInput = {
        throttle: false,
        reverse: false,
        left: false,
        right: false,
        handbrake: false,
      };
      this.sound.updateContinuous(false, 0, false, false, false);
    } else {
      this.camInitialized = false;
    }
    if (mode !== 'replay') {
      this.replayPlaying = false;
    }
  }

  resetRun(): void {
    this.barriers = cloneBarriers(this.track.barriers);
    this.builtBarriers?.sync(this.barriers);
    this.vehicle = createInitialVehicleState(this.track);
    this.session = createRaceSession(this.track);
    this.countdown = createCountdownState();
    this.countdownInitialBeeped = false;
    this.accumulator = 0;
    this.camReverseBlend = 0;
    this.camInitialized = false;
    this.visualLift = 0;
    this.carRig.root.visible = this.gameMode !== 'replay';
    this.replayRig.root.visible = this.gameMode === 'replay';

    // Reset checkpoint beacons to amber
    if (this.builtTrack) {
      for (const mat of this.builtTrack.checkpointBeacons) {
        mat.color.setHex(0xf59e0b);
        mat.emissive.setHex(0xf59e0b);
      }
    }

    // Clear particles
    for (const p of this.particles) {
      p.active = false;
    }

    this.syncCarVisuals(0);
    this.emitHud();
  }

  startGhostReplay(ghost: GhostRecording): void {
    this.replayGhost = ghost;
    const frames = ghost.frames;
    const lastFrameT = frames.length > 0 ? frames[frames.length - 1].t : 0;
    const durationSec = Math.max(
      0.05,
      lastFrameT > 0 ? lastFrameT : ghost.timeMs / 1000
    );

    this.replayTimeSec = 0;
    this.replayDurationSec = durationSec;
    this.replayPlaying = true;
    this.replaySpeed = 1;
    this.replayWheelSpin = 0;
    this.replayVisualLift = 0;
    this.replayHudTimer = 0;
    this.camReverseBlend = 0;
    this.camInitialized = false;

    applyGarageToRig(this.replayRig, {
      bodyColor: ghost.carColor || '#06B6D4',
      accentColor: '#F8FAFC',
      rimColor: '#CBD5E1',
      spoiler: 'gt',
    });

    this.barriers = cloneBarriers(this.track.barriers);
    this.builtBarriers?.sync(this.barriers);
    for (const p of this.particles) {
      p.active = false;
    }
    for (const slot of this.ghostSlots) {
      slot.rig.group.visible = false;
    }
    if (this.builtTrack) {
      for (const mat of this.builtTrack.checkpointBeacons) {
        mat.color.setHex(0xf59e0b);
        mat.emissive.setHex(0xf59e0b);
      }
    }

    this.setGameMode('replay');
    this.syncReplayVisuals(0);
    this.updateCamera(0);
    this.emitReplayHud();
  }

  setReplayPlaying(playing: boolean): void {
    if (!this.replayGhost) return;
    if (playing && this.replayTimeSec >= this.replayDurationSec - 0.01) {
      this.replayTimeSec = 0;
      this.replayWheelSpin = 0;
    }
    this.replayPlaying = playing;
    this.emitReplayHud();
  }

  seekReplay(timeMs: number): void {
    if (!this.replayGhost) return;
    this.replayTimeSec = Math.max(
      0,
      Math.min(this.replayDurationSec, timeMs / 1000)
    );
    for (const p of this.particles) {
      p.active = false;
    }
    this.syncReplayVisuals(0);
    this.updateCamera(0);
    this.emitReplayHud();
  }

  setReplaySpeed(speed: number): void {
    this.replaySpeed = Math.max(0.25, Math.min(4, speed));
    this.emitReplayHud();
  }

  restartReplay(): void {
    if (!this.replayGhost) return;
    this.replayTimeSec = 0;
    this.replayPlaying = true;
    this.replayWheelSpin = 0;
    this.camReverseBlend = 0;
    this.camInitialized = false;
    for (const p of this.particles) {
      p.active = false;
    }
    this.syncReplayVisuals(0);
    this.updateCamera(0);
    this.emitReplayHud();
  }

  stopReplay(): void {
    this.replayGhost = null;
    this.replayPlaying = false;
    this.replayLastSample = null;
    this.replayRig.root.visible = false;
    this.carRig.root.visible = true;
  }

  recoverCheckpoint(): void {
    if (
      this.gameMode !== 'playing' ||
      this.session.status !== 'racing' ||
      this.countdown.active
    ) {
      return;
    }
    this.vehicle = recoverToCheckpoint(this.session, this.track);
    this.camReverseBlend = 0;
    this.visualLift = 0;
    this.sound.playRecover();
    this.syncCarVisuals(0);
    this.emitHud();
  }

  setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.camInitialized = false;
  }

  setGhostRecording(ghost: GhostRecording | null): void {
    this.setGhostRecordings(ghost ? [ghost] : []);
  }

  setGhostRecordings(ghosts: GhostRecording[]): void {
    for (const slot of this.ghostSlots) {
      this.scene.remove(slot.rig.group);
      slot.rig.dispose();
    }
    this.ghostSlots = [];

    for (const rec of ghosts.slice(0, 6)) {
      if (!rec.frames || rec.frames.length === 0) continue;
      const color = rec.carColor || '#06B6D4';
      const rig = buildGhostCar(color, rec.label);
      rig.group.visible = false;
      this.scene.add(rig.group);
      this.ghostSlots.push({ recording: rec, rig });
    }
  }

  setShowGhost(show: boolean): void {
    this.showGhost = show;
    if (!show) {
      for (const slot of this.ghostSlots) {
        slot.rig.group.visible = false;
      }
    }
  }

  setGarageConfig(cfg: GarageConfig): void {
    this.garageConfig = cfg;
    applyGarageToRig(this.carRig, cfg);
  }

  setSettings(settings: GameSettings): void {
    this.showGhost = settings.showGhost;
    this.sound.setConfig(settings.soundEnabled, settings.soundVolume);
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    isFrenzy: boolean
  ): void {
    const slot = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % PARTICLE_COUNT;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.age = 0;
    slot.life = isFrenzy ? 0.38 : 0.55;
    slot.size = isFrenzy ? 0.55 : 0.85;
    slot.isFrenzy = isFrenzy;
  }

  private updateParticles(dt: number): void {
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      if (!p.active) {
        _dummy.position.set(0, -999, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _dummy.position.set(0, -999, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.age / p.life;
      const s = p.size * (p.isFrenzy ? 1 - t : 0.6 + t * 1.1);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.scale.setScalar(Math.max(0.01, s));
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      const activeSurface =
        this.gameMode === 'replay' ? this.replaySurface : this.vehicle.surface;
      _color.setHex(
        p.isFrenzy
          ? 0x06b6d4
          : activeSurface === 'dirt'
            ? 0xd97706
            : activeSurface === 'ice'
              ? 0xe0f2fe
              : 0xcbd5e1
      );
      this.particleMesh.setColorAt(i, _color);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private syncCarVisuals(dt: number): void {
    const v = this.vehicle;
    let targetLift = 0;
    if (v.grounded || v.tippedOver) {
      const cosP = Math.cos(v.pitch);
      const sinP = Math.sin(v.pitch);
      const cosR = Math.cos(v.roll);
      const sinR = Math.sin(v.roll);
      const a = sinR * cosP;
      const b = cosR * cosP;
      const c = -sinP;
      const lowestLocalY =
        -1.02 * Math.abs(a) + (b < 0 ? 1.35 * b : 0) - 1.95 * Math.abs(c);
      targetLift = Math.max(0, -lowestLocalY);
    }
    this.visualLift =
      dt > 0
        ? this.visualLift + (targetLift - this.visualLift) * Math.min(1, dt * 18)
        : targetLift;

    this.carRig.root.position.set(v.x, v.y + this.visualLift, v.z);
    this.carRig.root.rotation.order = 'YXZ';
    this.carRig.root.rotation.set(v.pitch, v.yaw, v.roll);

    // Wheel steering and spin
    this.carRig.wheels.flPivot.rotation.y = v.steerAngle;
    this.carRig.wheels.frPivot.rotation.y = v.steerAngle;
    this.carRig.wheels.flSpin.rotation.x = v.wheelSpin;
    this.carRig.wheels.frSpin.rotation.x = v.wheelSpin;
    this.carRig.wheels.rlSpin.rotation.x = v.wheelSpin;
    this.carRig.wheels.rrSpin.rotation.x = v.wheelSpin;

    // Ground contact shadow hides when airborne or tipped over
    this.carRig.shadowMesh.visible = v.grounded && !v.tippedOver;

    // Frenzy Mode subtle glowing thruster bar & taillight intensity
    const inp = this.getCombinedInput();
    if (v.frenzyMode) {
      this.carRig.frenzyGlowMat.emissiveIntensity = 2.6;
      this.carRig.tailLightMat.emissive.setHex(0x06b6d4);
      this.carRig.tailLightMat.emissiveIntensity = 2.2;
    } else {
      this.carRig.frenzyGlowMat.emissiveIntensity = 0.0;
      this.carRig.tailLightMat.emissive.setHex(0xef4444);
      this.carRig.tailLightMat.emissiveIntensity = inp.reverse ? 2.2 : 0.9;
    }

    // Spawn drift smoke or Frenzy sparks
    if (dt > 0 && this.gameMode === 'playing') {
      const fx = -Math.sin(v.yaw);
      const fz = -Math.cos(v.yaw);
      if (v.frenzyMode) {
        this.spawnParticle(
          v.x - fx * 1.9 + (Math.random() - 0.5) * 1.0,
          v.y + 0.35,
          v.z - fz * 1.9 + (Math.random() - 0.5) * 1.0,
          (Math.random() - 0.5) * 2,
          1.2 + Math.random() * 1.5,
          (Math.random() - 0.5) * 2,
          true
        );
      } else if (v.gearBoostTimer > 0 && v.grounded) {
        this.spawnParticle(
          v.x - fx * 1.9 + (Math.random() - 0.5) * 0.6,
          v.y + 0.35,
          v.z - fz * 1.9 + (Math.random() - 0.5) * 0.6,
          (Math.random() - 0.5) * 1.4,
          0.9 + Math.random() * 1.0,
          (Math.random() - 0.5) * 1.4,
          false
        );
      } else if (v.drifting && v.grounded) {
        this.spawnParticle(
          v.x - fx * 1.3 + (Math.random() - 0.5) * 1.5,
          v.y + 0.2,
          v.z - fz * 1.3 + (Math.random() - 0.5) * 1.5,
          (Math.random() - 0.5) * 1.5,
          0.9 + Math.random() * 1.1,
          (Math.random() - 0.5) * 1.5,
          false
        );
      }
    }

    // Update sun shadow frustum around player car
    this.sunLight.position.set(v.x + 42, v.y + 78, v.z + 32);
    this.sunTarget.position.set(v.x, v.y, v.z);
    this.sunTarget.updateMatrixWorld();

    // Update Ghost Cars
    const showGhostsNow =
      this.gameMode === 'playing' &&
      this.showGhost &&
      this.session.status === 'racing';
    const elapsedSec = this.session.elapsedMs / 1000;
    for (const slot of this.ghostSlots) {
      if (!showGhostsNow) {
        slot.rig.group.visible = false;
        continue;
      }
      const gf = sampleGhostAtTime(slot.recording, elapsedSec);
      if (gf) {
        slot.rig.group.visible = true;
        slot.rig.group.position.set(gf.x, gf.y, gf.z);
        slot.rig.group.rotation.order = 'YXZ';
        slot.rig.group.rotation.set(gf.pitch, gf.yaw, gf.roll);
      } else {
        slot.rig.group.visible = false;
      }
    }
  }

  private syncReplayVisuals(dt: number): void {
    const sample = sampleGhostReplay(this.replayGhost, this.replayTimeSec);
    this.replayLastSample = sample;
    if (!sample) {
      this.replayRig.root.visible = false;
      return;
    }

    const f = sample.frame;
    const trackSample = sampleTrackAt(this.track, f.x, f.z);
    this.replaySurface = trackSample.surface;
    this.replayProgress = trackSample.nearestProgress;

    const groundedApprox = f.y <= trackSample.groundY + 0.55;
    let targetLift = 0;
    if (groundedApprox) {
      const cosP = Math.cos(f.pitch);
      const sinP = Math.sin(f.pitch);
      const cosR = Math.cos(f.roll);
      const sinR = Math.sin(f.roll);
      const a = sinR * cosP;
      const b = cosR * cosP;
      const c = -sinP;
      const lowestLocalY =
        -1.02 * Math.abs(a) + (b < 0 ? 1.35 * b : 0) - 1.95 * Math.abs(c);
      targetLift = Math.max(0, -lowestLocalY);
    }
    this.replayVisualLift =
      dt > 0
        ? this.replayVisualLift +
          (targetLift - this.replayVisualLift) * Math.min(1, dt * 18)
        : targetLift;

    this.replayRig.root.visible = true;
    this.replayRig.root.position.set(f.x, f.y + this.replayVisualLift, f.z);
    this.replayRig.root.rotation.order = 'YXZ';
    this.replayRig.root.rotation.set(f.pitch, f.yaw, f.roll);

    if (dt > 0 && this.replayPlaying) {
      this.replayWheelSpin -= (sample.forwardSpeed * dt * this.replaySpeed) / 0.36;
    }

    this.replayRig.wheels.flPivot.rotation.y = f.steerAngle;
    this.replayRig.wheels.frPivot.rotation.y = f.steerAngle;
    this.replayRig.wheels.flSpin.rotation.x = this.replayWheelSpin;
    this.replayRig.wheels.frSpin.rotation.x = this.replayWheelSpin;
    this.replayRig.wheels.rlSpin.rotation.x = this.replayWheelSpin;
    this.replayRig.wheels.rrSpin.rotation.x = this.replayWheelSpin;
    this.replayRig.shadowMesh.visible = groundedApprox;

    if (f.frenzyMode) {
      this.replayRig.frenzyGlowMat.emissiveIntensity = 2.6;
      this.replayRig.tailLightMat.emissive.setHex(0x06b6d4);
      this.replayRig.tailLightMat.emissiveIntensity = 2.2;
    } else {
      this.replayRig.frenzyGlowMat.emissiveIntensity = 0.0;
      this.replayRig.tailLightMat.emissive.setHex(0xef4444);
      this.replayRig.tailLightMat.emissiveIntensity = sample.input.reverse
        ? 2.2
        : 0.9;
    }

    if (dt > 0 && this.replayPlaying) {
      const fx = -Math.sin(f.yaw);
      const fz = -Math.cos(f.yaw);
      if (f.frenzyMode) {
        this.spawnParticle(
          f.x - fx * 1.9 + (Math.random() - 0.5) * 1.0,
          f.y + 0.35,
          f.z - fz * 1.9 + (Math.random() - 0.5) * 1.0,
          (Math.random() - 0.5) * 2,
          1.2 + Math.random() * 1.5,
          (Math.random() - 0.5) * 2,
          true
        );
      } else if (sample.drifting && groundedApprox) {
        this.spawnParticle(
          f.x - fx * 1.3 + (Math.random() - 0.5) * 1.5,
          f.y + 0.2,
          f.z - fz * 1.3 + (Math.random() - 0.5) * 1.5,
          (Math.random() - 0.5) * 1.5,
          0.9 + Math.random() * 1.1,
          (Math.random() - 0.5) * 1.5,
          false
        );
      }
    }

    this.sunLight.position.set(f.x + 42, f.y + 78, f.z + 32);
    this.sunTarget.position.set(f.x, f.y, f.z);
    this.sunTarget.updateMatrixWorld();

    for (const slot of this.ghostSlots) {
      slot.rig.group.visible = false;
    }
  }

  private emitReplayHud(): void {
    if (!this.callbacks.onReplayUpdate) return;
    const sample =
      this.replayLastSample ??
      sampleGhostReplay(this.replayGhost, this.replayTimeSec);
    this.callbacks.onReplayUpdate({
      currentTimeMs: Math.round(this.replayTimeSec * 1000),
      durationMs: Math.round(this.replayDurationSec * 1000),
      playing: this.replayPlaying,
      speedMultiplier: this.replaySpeed,
      speed: sample?.speed ?? 0,
      backwardSpeed: sample?.backwardSpeed ?? 0,
      forwardSpeed: sample?.forwardSpeed ?? 0,
      frenzyMode: sample?.frame.frenzyMode ?? false,
      drifting: sample?.drifting ?? false,
      input: sample?.input ?? {
        throttle: false,
        reverse: false,
        left: false,
        right: false,
        handbrake: false,
      },
      inputSource: sample?.inputSource ?? 'inferred',
      progress: this.replayProgress,
      surface: this.replaySurface,
    });
  }

  private updateCamera(dt: number): void {
    const isReplay = this.gameMode === 'replay' && this.replayLastSample !== null;
    const v = isReplay
      ? {
          x: this.replayLastSample!.frame.x,
          y: this.replayLastSample!.frame.y,
          z: this.replayLastSample!.frame.z,
          yaw: this.replayLastSample!.frame.yaw,
          pitch: this.replayLastSample!.frame.pitch,
          totalSpeed: this.replayLastSample!.speed,
          backwardSpeed: this.replayLastSample!.backwardSpeed,
          forwardSpeed: this.replayLastSample!.forwardSpeed,
        }
      : this.vehicle;

    if (this.gameMode === 'title') {
      // Smooth world camera tour framing the car and opening track vista
      this.titleOrbitAngle += dt * 0.24;
      const gx = this.track.startGate.x;
      const gy = this.track.startGate.y;
      const gz = this.track.startGate.z;
      const radius = 24;
      _v1.set(
        gx + Math.sin(this.titleOrbitAngle) * radius,
        gy + 9.5 + Math.sin(this.titleOrbitAngle * 0.7) * 2.2,
        gz + Math.cos(this.titleOrbitAngle) * radius
      );
      _v2.set(
        gx - this.track.startGate.tx * 16,
        gy + 1.8,
        gz - this.track.startGate.tz * 16
      );
      if (!this.camInitialized) {
        this.camera.position.copy(_v1);
        this.camInitialized = true;
      } else {
        this.camera.position.lerp(_v1, 1 - Math.exp(-3.5 * dt));
      }
      this.camera.lookAt(_v2);
      return;
    }

    // Smoothly adapt camera when driving backward at high speed (Frenzy Mode)
    const targetRev =
      v.backwardSpeed > 22 ? 1 : v.forwardSpeed > 6 ? 0 : this.camReverseBlend;
    this.camReverseBlend +=
      (targetRev - this.camReverseBlend) * (1 - Math.exp(-4.2 * dt));

    if (this.cameraMode === 'first-person') {
      // Mount slightly above hood looking in travel direction (flips cleanly in reverse)
      const dirSign = this.camReverseBlend > 0.55 ? -1 : 1;
      const fx = -Math.sin(v.yaw) * dirSign;
      const fz = -Math.cos(v.yaw) * dirSign;
      this.camera.position.set(
        v.x + fx * 0.25,
        v.y + 1.48,
        v.z + fz * 0.25
      );
      _v2.set(
        v.x + fx * 28,
        v.y + 1.2 + v.pitch * -12 * dirSign,
        v.z + fz * 28
      );
      this.camera.lookAt(_v2);
      const targetFov = 70 + Math.min(20, v.totalSpeed * 0.12);
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-6 * dt));
      this.camera.updateProjectionMatrix();
      return;
    }

    const isClose = this.cameraMode === 'close';
    const baseDist = isClose ? 7.4 : 11.2;
    const baseHeight = isClose ? 3.2 : 4.8;
    const speedPull = Math.min(5.5, v.totalSpeed * 0.025);
    const dist = baseDist + speedPull;
    const height = baseHeight + speedPull * 0.28;

    // Swing cleanly around the side when transitioning to backward view
    const orbitAngle = v.yaw + Math.PI * this.camReverseBlend;
    const camDirX = Math.sin(orbitAngle);
    const camDirZ = Math.cos(orbitAngle);

    _v1.set(v.x + camDirX * dist, v.y + height, v.z + camDirZ * dist);
    _v2.set(
      v.x - camDirX * 8,
      v.y + (isClose ? 1.4 : 1.7),
      v.z - camDirZ * 8
    );

    if (!this.camInitialized) {
      this.camPos.copy(_v1);
      this.camLook.copy(_v2);
      this.camInitialized = true;
    } else {
      const posLambda = 1 - Math.exp(-10.5 * dt);
      const lookLambda = 1 - Math.exp(-14.0 * dt);
      this.camPos.lerp(_v1, posLambda);
      this.camLook.lerp(_v2, lookLambda);
    }

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    const targetFov =
      (isClose ? 66 : 62) + Math.min(18, v.totalSpeed * 0.09);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-6 * dt));
      this.camera.updateProjectionMatrix();
    }
  }

  private emitHud(): void {
    this.callbacks.onHudUpdate({
      elapsedMs: this.session.elapsedMs,
      speed: this.vehicle.totalSpeed,
      backwardSpeed: this.vehicle.backwardSpeed,
      frenzyMode: this.vehicle.frenzyMode,
      surface: this.vehicle.surface,
      onTrack: this.vehicle.onTrack,
      drifting: this.vehicle.drifting,
      grounded: this.vehicle.grounded,
      tippedOver: this.vehicle.tippedOver,
      gear: this.vehicle.gear,
      gearBoost: this.vehicle.gearBoostTimer > 0,
      rpmNorm: this.vehicle.rpmNorm,
      checkpointIndex: this.session.nextCheckpointIndex,
      totalCheckpoints: this.session.totalCheckpoints,
      progress: this.vehicle.progress,
      countdown: this.countdown.phase,
    });
  }

  private tick = (now: number): void => {
    if (this.disposed) return;

    const rawDt = Math.max(0, (now - this.lastTime) / 1000);
    this.lastTime = now;
    const dt = Math.min(rawDt, this.isSoftwareGl ? 0.16 : 0.05);

    if (this.gameMode === 'playing' && this.session.status === 'racing') {
      const input = this.getCombinedInput();

      if (this.countdown.active) {
        if (!this.countdownInitialBeeped) {
          this.countdownInitialBeeped = true;
          this.sound.playCountdownTick(false);
        }
        const prevPhase = this.countdown.phase;
        const cdRes = stepCountdown(this.countdown, dt * 1000);
        this.countdown = cdRes.state;
        if (cdRes.changedPhase !== null) {
          this.sound.playCountdownTick(cdRes.changedPhase === 'GO');
        }
        this.accumulator = 0;

        // Subtle grid revving sound & visual wheel angle while waiting on the line
        const revRpm = input.throttle ? 0.52 : input.reverse ? 0.36 : 0.12;
        this.vehicle.rpmNorm = revRpm;
        this.sound.updateContinuous(
          true,
          0,
          input.throttle || input.reverse,
          false,
          false,
          revRpm
        );

        this.hudTimer += dt;
        if (this.hudTimer >= 0.05 || this.countdown.phase !== prevPhase) {
          this.hudTimer = 0;
          this.emitHud();
        }
      } else {
        if (this.countdown.goBannerMs > 0) {
          const prevPhase = this.countdown.phase;
          this.countdown = stepCountdown(this.countdown, dt * 1000).state;
          if (this.countdown.phase !== prevPhase) {
            this.emitHud();
          }
        }

        this.accumulator += dt;
        let steps = 0;
        const maxStepsPerFrame = this.isSoftwareGl ? 12 : 6;

        while (
          this.accumulator >= PHYSICS_CONSTANTS.FIXED_DT &&
          steps < maxStepsPerFrame
        ) {
          const prevVehicle = this.vehicle;
          const wasGrounded = prevVehicle.grounded;
          this.vehicle = stepVehiclePhysics(
            prevVehicle,
            input,
            this.track,
            PHYSICS_CONSTANTS.FIXED_DT,
            undefined,
            this.barriers
          );
          stepBarriers(this.barriers, PHYSICS_CONSTANTS.FIXED_DT, (bx, bz, idx) =>
            sampleTrackAt(this.track, bx, bz, idx).groundY
          );

        // Gear upshift boost audio cue
        if (
          this.vehicle.gear > prevVehicle.gear &&
          this.vehicle.gearBoostTimer > 0
        ) {
          this.sound.playGearShift(this.vehicle.gear);
        }

        // Ramp boost audio trigger when leaving a ramp lip
        if (wasGrounded && !this.vehicle.grounded && this.vehicle.vy > 8) {
          this.sound.playRampBoost();
        }

        // Auto-recover safety net if car somehow falls far below world bounds
        if (this.vehicle.y < this.track.bounds.minY - 45) {
          this.vehicle = recoverToCheckpoint(this.session, this.track);
          this.sound.playRecover();
        }

        const res = updateRaceSession(
          this.session,
          this.track,
          prevVehicle,
          this.vehicle,
          PHYSICS_CONSTANTS.FIXED_DT,
          input
        );

        if (res.checkpointPassed !== null) {
          this.sound.playCheckpoint();
          this.callbacks.onCheckpointPass?.(res.checkpointPassed);
          const mat = this.builtTrack?.checkpointBeacons[res.checkpointPassed];
          if (mat) {
            mat.color.setHex(0x10b981);
            mat.emissive.setHex(0x10b981);
          }
        }

        if (res.finished) {
          this.sound.playFinish();
          this.sound.updateContinuous(false, 0, false, false, false);
          this.emitHud();
          this.callbacks.onRaceFinish({
            timeMs: this.session.elapsedMs,
            usedFrenzy: this.session.usedFrenzy,
            maxSpeed: this.session.maxSpeed,
            maxBackwardSpeed: this.session.maxBackwardSpeed,
            ghost: {
              seed: this.track.seed,
              timeMs: this.session.elapsedMs,
              carColor: this.garageConfig.bodyColor,
              createdAt: new Date().toISOString(),
              frames: this.session.recordedFrames,
            },
          });
          break;
        }

        this.accumulator -= PHYSICS_CONSTANTS.FIXED_DT;
        steps++;
      }

      this.sound.updateContinuous(
        this.session.status === 'racing',
        this.vehicle.totalSpeed,
        input.throttle || input.reverse,
        this.vehicle.drifting && !this.vehicle.frenzyMode,
        this.vehicle.frenzyMode,
        this.vehicle.rpmNorm
      );

        this.hudTimer += dt;
        if (this.hudTimer >= 0.05) {
          this.hudTimer = 0;
          this.emitHud();
        }
      }
    } else if (this.gameMode === 'replay' && this.replayGhost) {
      let stoppedAtEnd = false;
      if (this.replayPlaying) {
        this.replayTimeSec += dt * this.replaySpeed;
        if (this.replayTimeSec >= this.replayDurationSec) {
          this.replayTimeSec = this.replayDurationSec;
          this.replayPlaying = false;
          stoppedAtEnd = true;
        }
      }

      this.updateParticles(dt);
      this.syncReplayVisuals(dt);
      this.updateCamera(dt);

      this.replayHudTimer += dt;
      if (this.replayHudTimer >= 0.033 || stoppedAtEnd) {
        this.replayHudTimer = 0;
        this.emitReplayHud();
      }

      this.renderer.render(this.scene, this.camera);
      this.scheduleNextTick();
      return;
    }

    this.updateParticles(dt);
    this.builtBarriers?.sync(this.barriers);
    this.syncCarVisuals(dt);
    this.updateCamera(dt);

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextTick();
  };

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick(performance.now()));
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.renderer.domElement.removeEventListener(
      'webglcontextlost',
      this.handleContextLost
    );
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.handleContextRestored
    );
    this.renderer.domElement.removeEventListener(
      'gesturestart',
      this.handlePreventCanvasZoom
    );
    this.renderer.domElement.removeEventListener(
      'dblclick',
      this.handlePreventCanvasZoom
    );

    this.sound.dispose();
    this.builtTrack?.dispose();
    this.builtBarriers?.dispose();
    this.carRig.dispose();
    this.replayRig.dispose();
    for (const slot of this.ghostSlots) {
      slot.rig.dispose();
    }
    this.ghostSlots = [];
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
