import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { loadAntiphonAssets, type HotspotKey, type LoadedAssets } from './AssetLoader';
import { AntiphonWater } from './Water';
import { AntiphonAtmosphere } from './Atmosphere';
import { CameraRig, type NamedPreset } from './CameraRig';
import { OrganRig } from './Organ';
import { AudioEngine } from '../audio/AudioEngine';
import { OrganState } from '../sim/OrganState';
import {
  DEFAULT_USER_STOPS,
  MIDI_HIGH,
  MIDI_LOW,
  type EngineFrame,
  type EngineInput,
  type StopName,
  type StopSet,
} from '../sim/contracts';
import { KEY_CODE_TO_MIDI } from '../content/keymap';
import { PLACARDS } from '../content/placards';
import { useAppStore, type HotspotId, type QualityLevel } from '../state/store';

const FIXED_DT = 1 / 120;
const MAX_SUBSTEPS = 8;
const DPR_CAP: Record<QualityLevel, number> = { high: 2, medium: 1.5, low: 1.25 };
const HOTSPOT_IDS: HotspotId[] = ['console', 'vitrum', 'turbine', 'oculus'];

interface HotspotScreen {
  x: number;
  y: number;
  visible: boolean;
}

function createEnvironmentTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const sky = ctx.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, '#0a1a2b');
    sky.addColorStop(0.42, '#274b60');
    sky.addColorStop(0.56, '#3c2e1d');
    sky.addColorStop(1, '#090705');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 512, 256);
    const moon = ctx.createRadialGradient(115, 68, 0, 115, 68, 55);
    moon.addColorStop(0, 'rgba(215,235,255,1)');
    moon.addColorStop(0.2, 'rgba(170,205,235,0.9)');
    moon.addColorStop(1, 'rgba(120,160,200,0)');
    ctx.fillStyle = moon;
    ctx.fillRect(40, 0, 160, 140);
    const warm = ctx.createRadialGradient(300, 190, 0, 300, 190, 120);
    warm.addColorStop(0, 'rgba(255,175,95,0.95)');
    warm.addColorStop(1, 'rgba(255,150,70,0)');
    ctx.fillStyle = warm;
    ctx.fillRect(160, 70, 280, 186);
    const teal = ctx.createRadialGradient(410, 150, 0, 410, 150, 80);
    teal.addColorStop(0, 'rgba(84,230,196,0.55)');
    teal.addColorStop(1, 'rgba(84,230,196,0)');
    ctx.fillStyle = teal;
    ctx.fillRect(320, 70, 180, 160);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromEquirectangular(texture);
  texture.dispose();
  pmrem.dispose();
  return envRT.texture;
}

export class TideStage {
  private readonly container: HTMLElement;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private clock: THREE.Clock | null = null;
  private assets!: LoadedAssets;
  private organ!: OrganRig;
  private water!: AntiphonWater;
  private atmosphere!: AntiphonAtmosphere;
  private cameraRig!: CameraRig;
  private audio!: AudioEngine;
  private engine!: OrganState;
  private currentFrame!: EngineFrame;

  private readonly heldNotes = new Set<number>();
  private userStops: StopSet = { ...DEFAULT_USER_STOPS };
  private bellowsHeld = false;
  private pumpingHeld = false;
  private sluiceDesired = 0;
  private muted = false;

  private quality: QualityLevel;
  private readonly autoQuality: boolean;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private moonLight: THREE.DirectionalLight | null = null;
  private usePost = false;
  private firstFrameRendered = false;
  private firstFrameTime = 0;
  private maxFrameGapMs = 0;
  private frameCount = 0;
  private simTime = 0;
  private accumulator = 0;
  private lastTime = 0;
  private rafId = 0;
  private disposed = false;
  private lastUiUpdate = 0;
  private fpsWindowStart = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private autoCooldown = 0;
  private lowFpsAccum = 0;
  private highFpsAccum = 0;
  private readonly hiddenDuringReflection: THREE.Object3D[] = [];

  constructor(container: HTMLElement) {
    this.container = container;
    const params = new URLSearchParams(window.location.search);
    const qualityParam = params.get('quality');
    if (qualityParam === 'high' || qualityParam === 'medium' || qualityParam === 'low') {
      this.quality = qualityParam;
      this.autoQuality = false;
    } else {
      const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
      this.quality = coarse || window.innerWidth <= 700 ? 'low' : 'high';
      this.autoQuality = true;
    }
  }

  async init(): Promise<void> {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) {
      throw new Error('WebGL2 is not available in this browser. ANTIPHON needs hardware-accelerated WebGL2.');
    }

    const qaMode = new URLSearchParams(window.location.search).has('qa');
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
      preserveDrawingBuffer: qaMode,
    });
    this.renderer.domElement.id = 'stage-canvas';
    this.renderer.domElement.setAttribute('aria-label', 'Interactive 3D view of ANTIPHON: The Drowned Organ');
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.setClearColor(0x04090d, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.info.autoReset = false;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#04090d');
    this.scene.fog = new THREE.FogExp2('#07131a', 0.0135);
    this.camera = new THREE.PerspectiveCamera(40, this.getAspect(), 0.1, 260);

    this.applyRendererSize();
    this.cameraRig = new CameraRig(this.camera, this.renderer.domElement, (preset) => {
      useAppStore.getState().setCameraPreset(preset);
    });

    this.assets = await loadAntiphonAssets((progress, label) => {
      useAppStore.getState().setLoading(Math.round(progress * 100), label);
    });
    this.disposed = false;

    this.scene.add(this.assets.cavern.scene, this.assets.organ.scene, this.assets.tideworks.scene, this.assets.props.scene);
    for (const root of [this.assets.cavern.scene, this.assets.organ.scene, this.assets.tideworks.scene, this.assets.props.scene]) {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const raw of list) {
            const material = raw as THREE.MeshStandardMaterial;
            if ('envMapIntensity' in material) material.envMapIntensity = 0.85;
          }
        }
      });
    }

    const envTexture = createEnvironmentTexture(this.renderer);
    this.scene.environment = envTexture;
    this.scene.environmentIntensity = 0.62;

    this.organ = new OrganRig(this.scene, this.assets);
    this.water = new AntiphonWater(this.scene, this.quality);
    this.water.setLevel(0.45);
    this.atmosphere = new AntiphonAtmosphere(this.scene);
    this.setupLights();
    this.setupPostProcessing();

    const tidePool = this.assets.cavern.scene.getObjectByName('ENV_TidePool');
    if (tidePool) this.hiddenDuringReflection.push(tidePool);
    const cavern = this.assets.cavern.scene.getObjectByName('ENV_Cavern');
    if (cavern) this.hiddenDuringReflection.push(cavern);

    this.engine = new OrganState();
    this.currentFrame = this.engine.getFrame();
    this.audio = new AudioEngine();

    this.audio.setMuted(this.muted);
    this.organ.setViewportHeight(this.renderer.domElement.height);
    useAppStore.getState().setQuality(this.quality);
    useAppStore.getState().setCameraPreset('nave');

    // Compile shaders while the loading veil is still up so the first rendered
    // frame is not followed by a multi-second shader-compilation stall.
    try {
      this.renderer.compile(this.scene, this.camera);
    } catch {
      /* compile() is an optimisation; rendering still compiles lazily */
    }

    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('pointerdown', this.onFirstGesture, { capture: true });

    this.clock = new THREE.Clock();
    this.lastTime = performance.now();
    this.fpsWindowStart = this.lastTime;
    (window as unknown as Record<string, unknown>).__ANTIPHON__ = this;

    // Warm up both render-target and screen shader variants (and upload
    // textures) while the loading veil is still up. Without this first
    // reflection pass, the browser compiles the whole scene's render-target
    // shader variants after the first visible frame, which can stall for seconds.
    try {
      this.renderer.shadowMap.needsUpdate = true;
      this.water.update(this.camera, this.scene, this.renderer, 0, 0, this.hiddenDuringReflection);
      this.renderer.getContext().finish();
      if (this.composer) this.composer.render();
      else this.renderer.render(this.scene, this.camera);
      this.renderer.getContext().finish();
    } catch {
      /* warm-up is an optimisation; the loop below still renders */
    }
    this.lastTime = performance.now();
    this.fpsWindowStart = this.lastTime;

    this.rafId = requestAnimationFrame(this.tick);
  }

  private getAspect(): number {
    const w = this.container.clientWidth || window.innerWidth || 1920;
    const h = this.container.clientHeight || window.innerHeight || 1080;
    return w / Math.max(1, h);
  }

  private applyRendererSize(): void {
    const width = this.container.clientWidth || window.innerWidth || 1920;
    const height = this.container.clientHeight || window.innerHeight || 1080;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP[this.quality]));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  private setupLights(): void {
    const hemisphere = new THREE.HemisphereLight(0x7d9cb5, 0x1a120c, 0.9);
    this.scene.add(hemisphere);

    const moon = new THREE.DirectionalLight(0xbdd8ff, 2.4);
    moon.position.set(-7, 18, -7);
    moon.target.position.set(0, 4.5, 2.0);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    moon.shadow.camera.near = 1;
    moon.shadow.camera.far = 60;
    moon.shadow.camera.left = -17;
    moon.shadow.camera.right = 17;
    moon.shadow.camera.top = 20;
    moon.shadow.camera.bottom = -3;
    moon.shadow.bias = -0.0004;
    moon.shadow.normalBias = 0.03;
    this.scene.add(moon, moon.target);
    this.moonLight = moon;

    // A soft cool fill from the camera side reveals the basalt and limestone
    // without competing with the moon key through the oculus.
    const fill = new THREE.DirectionalLight(0x7fa5c0, 0.55);
    fill.position.set(8, 12, 20);
    fill.target.position.set(0, 4, 0);
    this.scene.add(fill, fill.target);

    const warmKey = new THREE.SpotLight(0xffb66a, 32, 26, Math.PI / 4.2, 0.72, 2);
    warmKey.position.set(0, 6.2, 9.5);
    warmKey.target.position.set(0, 2.2, 4.0);
    this.scene.add(warmKey, warmKey.target);

    const poolGlow = new THREE.PointLight(0x54e6c4, 8, 15, 2);
    poolGlow.position.set(0, 1.0, 8.6);
    this.scene.add(poolGlow);

    const crownRim = new THREE.PointLight(0xffc27d, 2.2, 16, 2);
    crownRim.position.set(0, 8.4, 2.6);
    this.scene.add(crownRim);
  }

  private setupPostProcessing(): void {
    this.usePost = this.quality !== 'low';
    if (!this.usePost) return;
    const width = this.container.clientWidth || window.innerWidth || 1920;
    const height = this.container.clientHeight || window.innerHeight || 1080;
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      this.quality === 'high' ? 0.14 : 0.08,
      0.55,
      0.9,
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.composer.setSize(width, height);
  }

  private applyQuality(next: QualityLevel): void {
    if (next === this.quality) return;
    this.quality = next;
    this.applyRendererSize();
    this.water?.setReflectionEnabled(next === 'high');
    const nextUsePost = next !== 'low';
    if (nextUsePost && !this.composer) this.setupPostProcessing();
    this.usePost = nextUsePost;
    if (this.bloomPass) {
      this.bloomPass.strength = next === 'high' ? 0.14 : 0.08;
      this.bloomPass.enabled = nextUsePost;
    }
    if (this.moonLight) {
      const shadowSize = next === 'high' ? 2048 : 1024;
      if (this.moonLight.shadow.mapSize.x !== shadowSize) {
        this.moonLight.shadow.mapSize.set(shadowSize, shadowSize);
        this.moonLight.shadow.map?.dispose();
        this.moonLight.shadow.map = null;
      }
    }
    useAppStore.getState().setQuality(next);
  }

  private readonly onResize = (): void => {
    if (!this.renderer) return;
    this.applyRendererSize();
    const width = this.container.clientWidth || window.innerWidth || 1920;
    const height = this.container.clientHeight || window.innerHeight || 1080;
    this.composer?.setSize(width, height);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.water?.setResolution(size.x, size.y);
    this.organ?.setViewportHeight(size.y);
  };

  private readonly onFirstGesture = (): void => {
    void this.unlockAudio();
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const store = useAppStore.getState();
    if (event.key === 'Escape') {
      if (store.placard) {
        store.setPlacard(null);
        event.preventDefault();
      }
      return;
    }

    void this.unlockAudio();

    const target = event.target as HTMLElement | null;
    const editing =
      !!target &&
      (target.closest('input, textarea, select, [role="dialog"], [contenteditable="true"]') !== null);
    if (editing || event.repeat) return;

    const midi = KEY_CODE_TO_MIDI[event.code];
    if (midi !== undefined) {
      event.preventDefault();
      this.pressNote(midi);
      return;
    }
    // Space activates a focused button natively; only use it for the bellows
    // when focus is not on a button.
    const onButton = !!target && target.closest('button') !== null;
    if (event.code === 'Space') {
      if (!onButton) {
        event.preventDefault();
        this.setBellows(true);
      }
      return;
    }
    if (event.code === 'KeyP') {
      if (!onButton) {
        event.preventDefault();
        this.setPumping(true);
      }
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    const midi = KEY_CODE_TO_MIDI[event.code];
    if (midi !== undefined) {
      this.releaseNote(midi);
      return;
    }
    if (event.code === 'Space') {
      this.setBellows(false);
      return;
    }
    if (event.code === 'KeyP') {
      this.setPumping(false);
    }
  };

  private readonly onBlur = (): void => {
    this.releaseAllNotes();
    this.bellowsHeld = false;
    this.pumpingHeld = false;
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) this.onBlur();
  };

  async unlockAudio(): Promise<void> {
    if (!this.audio || this.audio.unlocked) return;
    await this.audio.unlock();
    if (this.audio.unlocked) {
      this.audio.setMuted(this.muted);
      useAppStore.getState().setAudioReady(true);
    }
  }

  pressNote(midi: number): void {
    if (!Number.isInteger(midi) || midi < MIDI_LOW || midi > MIDI_HIGH) return;
    this.heldNotes.add(midi);
  }

  releaseNote(midi: number): void {
    this.heldNotes.delete(midi);
  }

  releaseAllNotes(): void {
    this.heldNotes.clear();
  }

  toggleStop(stop: StopName): void {
    const state = this.currentFrame?.state;
    if (state === 'antiphon' || state === 'greatSwell') return;
    this.userStops = { ...this.userStops, [stop]: !this.userStops[stop] };
  }

  setBellows(held: boolean): void {
    this.bellowsHeld = held;
  }

  setPumping(held: boolean): void {
    this.pumpingHeld = held;
  }

  setSluice(value: number): void {
    this.sluiceDesired = Math.min(1, Math.max(0, value));
  }

  startAntiphon(): void {
    if (!this.engine) return;
    this.engine.startAntiphon();
  }

  stopAntiphon(): void {
    if (!this.engine) return;
    this.engine.stopAntiphon();
  }

  toggleAntiphon(): void {
    const state = this.currentFrame?.state;
    if (!this.engine) return;
    if (state === 'antiphon') this.engine.stopAntiphon();
    else if (state !== 'drowned' && state !== 'greatSwell' && state !== 'loading' && state !== 'error') this.engine.startAntiphon();
  }

  toggleMute(): void {
    void this.unlockAudio();
    this.muted = !this.muted;
    this.audio?.setMuted(this.muted);
    useAppStore.getState().setMuted(this.muted);
  }

  setCameraPreset(preset: NamedPreset): void {
    this.cameraRig?.setPreset(preset);
    useAppStore.getState().setCameraPreset(preset);
  }

  openHotspot(id: HotspotId): void {
    useAppStore.getState().setPlacard(id);
  }

  closeHotspot(): void {
    useAppStore.getState().setPlacard(null);
  }

  private buildInput(): EngineInput {
    return {
      heldNotes: this.heldNotes,
      userStops: this.userStops,
      bellows: this.bellowsHeld,
      sluice: this.sluiceDesired,
      pumping: this.pumpingHeld,
    };
  }

  private readonly tick = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.tick);
    this.renderFrame();
  };

  private renderFrame(): void {
    this.renderer.info.reset();
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    let dt = rawDt;
    this.lastTime = now;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.05);
    if (this.firstFrameRendered && Number.isFinite(rawDt) && rawDt >= 0) {
      this.maxFrameGapMs = Math.max(this.maxFrameGapMs, rawDt * 1000);
    }
    const time = now / 1000;

    // Fixed-step simulation.
    this.accumulator += dt;
    let lastStepFrame: EngineFrame | null = null;
    let steps = 0;
    const input = this.buildInput();
    while (this.accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
      lastStepFrame = this.engine.step(FIXED_DT, input);
      this.accumulator -= FIXED_DT;
      steps += 1;
    }
    if (this.accumulator > FIXED_DT * MAX_SUBSTEPS) this.accumulator = 0;
    if (lastStepFrame) {
      this.currentFrame = lastStepFrame;
      this.simTime = lastStepFrame.t;
    }

    const frame = this.currentFrame;
    // DROWNED closes the sluice in the model; keep the requested input in sync so
    // the organ does not immediately re-open it when the visitor clears the flood.
    if (frame.drowned && this.sluiceDesired !== 0) this.sluiceDesired = 0;

    // Visual updates.
    this.cameraRig.update(dt);
    this.organ.update(frame, dt, time, this.pumpingHeld);
    this.water.setLevel(frame.tide);
    const energy = Math.min(1, frame.soundingNotes.length / 8 + (frame.state === 'greatSwell' ? 0.4 : 0));
    // Refresh the shadow map once per rendered frame, before the reflection and
    // main passes, so both see the same shadows.
    this.renderer.shadowMap.needsUpdate = true;
    this.water.update(this.camera, this.scene, this.renderer, time, energy, this.hiddenDuringReflection);
    this.atmosphere.update(time, frame, this.water.level);
    this.audio.update(frame);

    // Frame metrics.
    this.frameCount += 1;
    this.fpsFrames += 1;
    const fpsElapsed = now - this.fpsWindowStart;
    if (fpsElapsed >= 500) {
      this.currentFps = (this.fpsFrames * 1000) / fpsElapsed;
      this.fpsFrames = 0;
      this.fpsWindowStart = now;
      this.maybeAdjustQuality(now);
    }

    // Render.
    if (this.usePost && this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    const drawCalls = this.renderer.info.render.calls;
    const triangles = this.renderer.info.render.triangles;

    if (!this.firstFrameRendered) {
      this.firstFrameRendered = true;
      this.firstFrameTime = now;
      useAppStore.getState().setReady(true);
    }

    // UI store updates, throttled to keep React out of the render loop.
    if (now - this.lastUiUpdate >= 80) {
      this.lastUiUpdate = now;
      const store = useAppStore.getState();
      store.setFrame(frame);
      store.setFps(this.currentFps);
      store.setAudioReady(this.audio.unlocked);
      store.setCameraPreset(this.cameraRig.getPreset());
    }

    const runtimeState: Record<string, unknown> = {
      frame: this.frameCount,
      t: frame.t,
      ready: this.firstFrameRendered,
      firstFrameMs: this.firstFrameRendered ? Math.round(this.firstFrameTime) : null,
      elapsedMs: Math.round(now),
      maxFrameGapMs: Math.round(this.maxFrameGapMs * 100) / 100,
      state: frame.state,
      wind: frame.wind,
      tide: frame.tide,
      sluice: frame.sluice,
      pumping: this.pumpingHeld,
      bellows: this.bellowsHeld,
      activeNotes: [...frame.soundingNotes],
      activeStops: [...frame.activeStops],
      drowned: frame.drowned,
      awash: frame.awash,
      antiphonBeat: frame.antiphon.beat,
      antiphonActive: frame.antiphon.active,
      awaitingSwell: frame.awaitingSwell,
      swellsCompleted: frame.swellsCompleted,
      greatSwellRemaining: frame.greatSwellRemaining,
      quality: this.quality,
      audioReady: this.audio.unlocked,
      muted: this.muted,
      cameraPreset: this.cameraRig.getPreset(),
      fps: Number(this.currentFps.toFixed(2)),
      drawCalls,
      triangles,
      placard: useAppStore.getState().placard,
      userStops: { ...this.userStops },
    };
    (window as unknown as Record<string, unknown>).__SCENE_STATE__ = runtimeState;
  }

  private maybeAdjustQuality(now: number): void {
    if (!this.autoQuality || !this.firstFrameRendered) return;
    if ((now - this.firstFrameTime) / 1000 < 16) return;
    if (this.autoCooldown > 0) {
      this.autoCooldown -= 0.5;
      return;
    }
    if (this.currentFps < 40) {
      this.lowFpsAccum += 0.5;
      this.highFpsAccum = 0;
    } else if (this.currentFps > 55) {
      this.highFpsAccum += 0.5;
      this.lowFpsAccum = 0;
    } else {
      this.lowFpsAccum = 0;
      this.highFpsAccum = 0;
    }

    if (this.lowFpsAccum >= 2 && this.quality !== 'low') {
      this.applyQuality(this.quality === 'high' ? 'medium' : 'low');
      this.autoCooldown = 8;
      this.lowFpsAccum = 0;
      this.highFpsAccum = 0;
    } else if (this.highFpsAccum >= 12 && this.quality !== 'high') {
      this.applyQuality(this.quality === 'low' ? 'medium' : 'high');
      this.autoCooldown = 8;
      this.lowFpsAccum = 0;
      this.highFpsAccum = 0;
    }
  }

  getHotspotScreens(): Record<HotspotId, HotspotScreen> {
    const result = {} as Record<HotspotId, HotspotScreen>;
    if (!this.organ || !this.camera) {
      for (const id of HOTSPOT_IDS) result[id] = { x: 0, y: 0, visible: false };
      return result;
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.camera.updateMatrixWorld();
    for (const id of HOTSPOT_IDS) {
      const point = this.organ.getHotspotWorldPosition(id as HotspotKey).project(this.camera);
      const visible = point.z > -1 && point.z < 1 && Math.abs(point.x) < 0.94 && Math.abs(point.y) < 0.94;
      result[id] = {
        x: (point.x * 0.5 + 0.5) * rect.width,
        y: (-point.y * 0.5 + 0.5) * rect.height,
        visible,
      };
    }
    return result;
  }

  debugAdvance(seconds: number): EngineFrame {
    const steps = Math.max(0, Math.round(seconds / FIXED_DT));
    const input = this.buildInput();
    for (let i = 0; i < steps; i += 1) {
      this.currentFrame = this.engine.step(FIXED_DT, input);
    }
    this.accumulator = 0;
    return this.currentFrame;
  }

  debugSetSluice(value: number): void {
    this.setSluice(value);
  }

  debugSetWind(value: number): void {
    const engine = this.engine as unknown as { wind?: number };
    if (typeof engine.wind === 'number') engine.wind = Math.min(100, Math.max(0, value));
  }

  debugReleaseAll(): void {
    this.releaseAllNotes();
    this.bellowsHeld = false;
    this.pumpingHeld = false;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pointerdown', this.onFirstGesture, { capture: true });
    this.cameraRig?.dispose();
    this.organ?.dispose();
    this.water?.dispose();
    this.atmosphere?.dispose();
    this.audio?.dispose();
    this.composer?.dispose?.();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
    (window as unknown as Record<string, unknown>).__ANTIPHON__ = null;
  }
}
